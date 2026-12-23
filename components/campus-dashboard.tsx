"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import { useRouter } from "next/navigation";
import { ArrowUpRight, BookOpen, Building2, CalendarDays, CheckCircle2, ClipboardList, Download, GraduationCap, LayoutDashboard, Loader2, Megaphone, RefreshCw, Search, Users } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage, exportCsv } from "@/lib/client/api";
import { ImportDialog } from "@/components/campus/import-dialog";
import { LocationImportDialog } from "@/components/campus/location-import-dialog";
import type { MapPoint } from "@/components/campus/location-picker";
import type { ImportResource } from "@/lib/campus/import-policy";
import { campuses, campusFor, type CampusId } from "@/lib/campus/geography";
import { ScheduleDialog } from "@/components/campus/schedule-dialog";
import { SchoolScheduleDialog } from "@/components/campus/school-schedule-dialog";
import { hasTeachingProperties } from "@/lib/campus/location-properties";
import { DemographicAnalytics } from "@/components/campus/demographic-analytics";
import { sectionHref, type CampusSection } from "@/lib/campus/navigation";

const LocationPicker = dynamic(() => import("@/components/campus/location-picker"), { ssr: false, loading: () => <p role="status">Loading location picker...</p> });

type Row = { _id: string; [key: string]: unknown };
type Section = CampusSection;
type Data = Record<Exclude<Section, "overview">, Row[]> & {
  staff: { name: string; role: string }; lecturers: Row[]; integrationConfigured: boolean;
};
type Field = { key: string; label: string; type?: string; options?: string[]; source?: "departments" | "programmes" | "courses" | "rooms" | "lecturers"; required?: boolean; min?: number; max?: number };

const tabs = [
  ["overview", "Overview", LayoutDashboard], ["rooms", "Rooms & locations", Building2],
  ["departments", "Schools", GraduationCap], ["courses", "Courses", BookOpen],
  ["programmes", "Study programmes", GraduationCap],
  ["timetable", "Timetable", CalendarDays], ["announcements", "Announcements", Megaphone],
  ["students", "Student accounts", Users], ["bookings", "Room bookings", CalendarDays],
] as const;
const fields: Partial<Record<Section, Field[]>> = {
  rooms: [
    { key: "code", label: "Location code" }, { key: "name", label: "Location name" }, { key: "building", label: "Building" },
    { key: "spaceType", label: "Space type", options: ["lecture_room", "laboratory", "seminar_room", "office", "library", "clinic", "cafeteria", "residence", "administrative", "other"] },
    { key: "floor", label: "Floor", type: "number", min: -10, max: 200 }, { key: "capacity", label: "Capacity", type: "number", min: 0, max: 10000 },
    { key: "latitude", label: "Latitude", type: "number", min: -90, max: 90 }, { key: "longitude", label: "Longitude", type: "number", min: -180, max: 180 },
    { key: "equipment", label: "Equipment (comma separated)", required: false },
    { key: "description", label: "Description", type: "textarea", required: false },
    { key: "isAvailable", label: "Available", type: "checkbox" },
  ],
  departments: [{ key: "code", label: "School code" }, { key: "name", label: "School name" }],
  programmes: [{ key: "code", label: "Programme code" }, { key: "name", label: "Programme name" }, { key: "department", label: "School", source: "departments" }, { key: "campus", label: "Assigned campus", options: ["main", "ridgeway"] }, { key: "courses", label: "Programme courses", type: "multiselect", source: "courses", required: false }],
  courses: [{ key: "code", label: "Course code" }, { key: "title", label: "Course title" }, { key: "department", label: "School", source: "departments" }],
  timetable: [
    { key: "academicYear", label: "Academic year" }, { key: "semester", label: "Semester" },
    { key: "department", label: "School", source: "departments" }, { key: "course", label: "Course", source: "courses" },
    { key: "room", label: "Room", source: "rooms" }, { key: "cohort", label: "Cohort" }, { key: "lecturerId", label: "Lecturer", source: "lecturers" },
    { key: "dayOfWeek", label: "Day", options: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] },
    { key: "startTime", label: "Start time (Lusaka)", type: "time" }, { key: "endTime", label: "End time (Lusaka)", type: "time" },
    { key: "notes", label: "Notes", type: "textarea", required: false }, { key: "status", label: "Visibility", options: ["draft", "published"] },
    { key: "classSize", label: "Class size (0 if not yet verified)", type: "number", min: 0, max: 10000 },
    { key: "requiredEquipment", label: "Required equipment (comma separated)", required: false },
    { key: "roomType", label: "Required room type", options: ["lecture_room", "laboratory", "seminar_room"] },
  ],
  announcements: [{ key: "title", label: "Title" }, { key: "message", label: "Message", type: "textarea" }, { key: "priority", label: "Priority", options: ["normal", "important", "urgent"] }, { key: "status", label: "Visibility", options: ["draft", "published"] }],
  students: [
    { key: "studentId", label: "Student ID" }, { key: "name", label: "Full name" }, { key: "email", label: "Email", type: "email" },
    { key: "password", label: "Password (10+ characters; leave blank to keep existing)", type: "password", required: false },
    { key: "program", label: "Study programme", source: "programmes", required: false },
    { key: "mainCourse", label: "Main course", source: "courses", required: false },
    { key: "electiveCourses", label: "Elective courses (select at least four)", type: "multiselect", source: "courses", required: false },
    { key: "year", label: "Year", required: false }, { key: "phone", label: "Phone", required: false },
    { key: "status", label: "Account status", options: ["active", "pending", "inactive"] },
    { key: "loginDisabled", label: "Sign-in disabled (set a new password to enable)", type: "checkbox" },
    { key: "alumniVerified", label: "Verified alumnus", type: "checkbox" },
  ],
};
const columns: Record<Exclude<Section, "overview">, string[]> = {
  rooms: ["code", "name", "building", "spaceType", "capacity", "isAvailable"],
  departments: ["code", "name"], courses: ["code", "title", "department"],
  programmes: ["code", "name", "department", "campus", "courses"],
  timetable: ["academicYear", "semester", "course", "room", "cohort", "lecturer", "classSize", "dayOfWeek", "startTime", "endTime", "status"],
  announcements: ["title", "message", "priority", "status"],
  students: ["studentId", "name", "email", "department", "program", "mainCourse", "electiveCourses", "campus", "status", "alumniVerified"],
  bookings: ["user", "room", "title", "purpose", "attendees", "startTime", "endTime", "status", "cancellationReason"],
};
const labels: Record<string, string> = { studentId: "Student ID", department: "School", spaceType: "Space type", isAvailable: "Available", dayOfWeek: "Day", startTime: "Start", endTime: "End", academicYear: "Academic year", cancellationReason: "Cancellation reason", code: "Code", name: "Name", title: "Title", building: "Building", capacity: "Capacity", campus: "Campus", program: "Programme", courses: "Courses", mainCourse: "Main course", electiveCourses: "Electives", email: "Email", status: "Status", priority: "Priority", message: "Message", semester: "Semester", course: "Course", room: "Room", cohort: "Teaching group", lecturer: "Lecturer", classSize: "Class size", alumniVerified: "Verified alumnus", user: "Student", purpose: "Purpose", attendees: "Attendees" };
const descriptions: Record<Section, string> = {
  overview: "A connected view of your university. Review priorities and move work forward.",
  students: "Manage student identities, programme assignments and account access.",
  departments: "Maintain the university's academic schools and their catalogue.",
  programmes: "Connect each study programme to its school and verified campus.",
  courses: "Maintain course records and their academic school assignments.",
  rooms: "Keep campus spaces accurate, available and ready for teaching.",
  timetable: "Plan teaching, review draft allocations and publish enrolled sections.",
  announcements: "Keep students informed with clear, timely campus notices.",
  bookings: "Review student room requests and manage shared teaching spaces.",
};
const badgeTone: Record<string, string> = { published: "green", active: "green", confirmed: "green", pending: "amber", important: "amber", draft: "blue", urgent: "red", cancelled: "red", inactive: "red" };

function CourseSelection({ label, courses, selected, minimum = 0, onChange }: {
  label: string; courses: Row[]; selected: string[]; minimum?: number; onChange: (selected: string[]) => void;
}) {
  const [search, setSearch] = useState("");
  const selectedSet = new Set(selected);
  const filtered = courses.filter((course) => display(course).toLowerCase().includes(search.trim().toLowerCase()));
  const ready = selected.length >= minimum;
  function toggle(id: string) {
    onChange(selectedSet.has(id) ? selected.filter((course) => course !== id) : [...selected, id]);
  }
  return <div className="course-selection-field">
    <div className="course-selection-heading">
      <span>{label}</span>
      <span className={ready ? "course-selection-count ready" : "course-selection-count"}>{selected.length}{minimum ? ` / ${minimum} minimum` : " selected"}</span>
    </div>
    <input type="search" aria-label={`Search ${label.toLowerCase()}`} placeholder="Search by course code or title" value={search} onChange={(event) => setSearch(event.target.value)} />
    <div className="course-selection-list" role="group" aria-label={label}>
      {filtered.map((course) => <label key={course._id} className={selectedSet.has(course._id) ? "course-selection-option selected" : "course-selection-option"}>
        <input type="checkbox" checked={selectedSet.has(course._id)} onChange={() => toggle(course._id)} />
        <span><strong>{String(course.code)}</strong><small>{String(course.title)}</small></span>
      </label>)}
      {!filtered.length && <p className="course-selection-empty">{courses.length ? "No courses match this search." : "Choose a programme first or add courses to its catalogue."}</p>}
    </div>
    {minimum > 0 && <small className={ready ? "course-selection-help ready" : "course-selection-help"}>
      {ready ? `Selection complete: ${selected.length} distinct electives.` : `Select ${minimum - selected.length} more elective${minimum - selected.length === 1 ? "" : "s"} to continue.`}
    </small>}
  </div>;
}

function display(value: unknown): string {
  if (value === null || value === undefined) return "—";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (Array.isArray(value)) return value.map(display).join(", ") || "—";
  if (typeof value === "object") {
    const item = value as Record<string, unknown>;
    return [item.code || item.studentId, item.name || item.title].filter(Boolean).join(" · ") || "—";
  }
  return String(value);
}
function initials(value: unknown): string {
  return String(value || "").split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]).join("").toUpperCase() || "S";
}
function mapPoint(row: Record<string, unknown>): MapPoint | null {
  const { latitude, longitude } = row;
  return typeof latitude === "number" && Number.isFinite(latitude) && Math.abs(latitude) <= 90 &&
    typeof longitude === "number" && Number.isFinite(longitude) && Math.abs(longitude) <= 180 ? { latitude, longitude } : null;
}

export function CampusDashboard({ initialSection = "overview", initialStatus, registrationReview = false }: {
  initialSection?: Section; initialStatus?: string; registrationReview?: boolean;
}) {
  const router = useRouter();
  const section = initialSection;
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [search, setSearch] = useState("");
  const [editor, setEditor] = useState<Record<string, unknown> | null>(null);
  const [importing, setImporting] = useState<ImportResource | null>(null);
  const [importingLocations, setImportingLocations] = useState(false);
  const [scheduling, setScheduling] = useState(false);
  const [schoolScheduling, setSchoolScheduling] = useState(false);
  const [campusId, setCampusId] = useState<CampusId>("main");
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState(initialStatus && ["active", "pending", "inactive", "draft", "published", "confirmed", "cancelled"].includes(initialStatus) ? initialStatus : "all");
  const [termFilter, setTermFilter] = useState("all");
  const [dayFilter, setDayFilter] = useState("all");
  const searchInput = useRef<HTMLInputElement>(null);
  const refreshId = useRef(0);

  const load = useCallback(async () => {
    const id = ++refreshId.current;
    try { const result = await api<Data>("/api/campus"); if (id === refreshId.current) { setData(result); setLoadError(""); } }
    catch (error) { if (id === refreshId.current) setLoadError(errorMessage(error)); }
    finally { if (id === refreshId.current) setLoading(false); }
  }, []);
  useEffect(() => {
    let active = true;
    const id = ++refreshId.current;
    api<Data>("/api/campus")
      .then((result) => { if (active && id === refreshId.current) setData(result); })
      .catch((error: unknown) => { if (active && id === refreshId.current) setLoadError(errorMessage(error)); })
      .finally(() => { if (active && id === refreshId.current) setLoading(false); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    if (working || editor || importing || importingLocations || scheduling || schoolScheduling || loading) return;
    const refresh = () => { if (document.visibilityState === "visible") void load(); };
    const timer = window.setInterval(refresh, 15_000);
    window.addEventListener("focus", refresh);
    return () => { window.clearInterval(timer); window.removeEventListener("focus", refresh); };
  }, [working, editor, importing, importingLocations, scheduling, schoolScheduling, loading, load]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") { event.preventDefault(); searchInput.current?.focus(); }
      if (event.key === "Escape" && !editor && !importing && !importingLocations) { setSearch(""); setPage(1); }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editor, importing, importingLocations]);

  function navigate(next: Section) { router.push(sectionHref(next)); }
  function edit(row?: Row) {
    const value: Record<string, unknown> = row ? { _id: row._id } : {};
    for (const field of fields[section] || []) {
      const current = row?.[field.key];
      value[field.key] = field.type === "password" ? "" : field.type === "multiselect" ? (Array.isArray(current) ? current.map((item) => item && typeof item === "object" ? (item as Row)._id : item) : []) :
        (field.key === "equipment" || field.key === "requiredEquipment") && Array.isArray(current) ? current.join(", ") :
        current && typeof current === "object" ? (current as Row)._id :
        current ?? (field.key === "alumniVerified" || field.key === "loginDisabled" ? false : field.type === "checkbox" ? true : field.key === "latitude" || field.key === "longitude" ? "" : field.type === "number" ? 0 : field.key === "dayOfWeek" ? 1 : field.options?.[0] || "");
    }
    if (section === "rooms" && row) {
      const point = mapPoint(row);
      const campus = point ? campusFor(point) : null;
      if (campus) setCampusId(campus.id);
    }
    if (section === "timetable" && row?.room && typeof row.room === "object") {
      const room = row.room as Row;
      const point = mapPoint(room);
      const campus = point ? campusFor(point) : null;
      if (campus) setCampusId(campus.id);
      value.roomType = row.roomType ?? room.spaceType ?? "lecture_room";
    }
    setEditor(value);
    setError("");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (!editor) return;
    if (section === "rooms") {
      const point = mapPoint(editor);
      if (!point || campusFor(point)?.id !== campusId) { setError("Choose coordinates inside the selected UNZA campus."); return; }
    }
    setWorking(true); setError(""); setNotice("");
    const body = { ...editor };
    if ("equipment" in body) body.equipment = String(body.equipment).split(",").map((item) => item.trim()).filter(Boolean);
    if ("requiredEquipment" in body) body.requiredEquipment = String(body.requiredEquipment).split(",").map((item) => item.trim()).filter(Boolean);
    if (body.password === "") delete body.password;
    try {
      await api(`/api/campus/${section}`, { method: editor._id ? "PATCH" : "POST", body });
      setEditor(null);
      await load();
      setNotice(section === "timetable" && body.status === "published" ? "Timetable published. Conflicting bookings were cancelled automatically." : "Changes saved successfully.");
    } catch (error) { setError(error instanceof Error ? error.message : "Unable to save."); }
    finally { setWorking(false); }
  }
  async function remove(row: Row) {
    const managed = section === "timetable" && row.enrollmentManaged === true;
    if (!window.confirm(managed ? "Delete every section and session for this course and term, including published classes? This cannot be undone." : "Delete this record? This cannot be undone.")) return;
    setWorking(true); setError("");
    try { await api(`/api/campus/${section}?id=${row._id}${managed ? "&entireCourse=true" : ""}`, { method: "DELETE" }); await load(); setNotice(managed ? "All course sections for this term were deleted." : "Record deleted."); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to delete."); }
    finally { setWorking(false); }
  }
  async function bookingStatus(row: Row, status: string) {
    if (status === "cancelled" && !window.confirm("Cancel this room booking?")) return;
    setWorking(true); setError("");
    try { await api(`/api/campus/bookings/${row._id}`, { method: "PATCH", body: { status } }); await load(); setNotice(status === "confirmed" ? "Booking approved." : "Booking cancelled."); }
    catch (error) { setError(error instanceof Error ? error.message : "Unable to update booking."); }
    finally { setWorking(false); }
  }

  const title = registrationReview ? "Registration review" : section === "overview" ? "University overview" : tabs.find(([id]) => id === section)?.[1] ?? "Overview";
  const recordLabel = section === "departments" ? "school" : section === "courses" ? "course" : section === "programmes" ? "programme" : section === "students" ? "student account" : "record";
  const rows = section === "overview" ? [] : (data?.[section] || []).filter((row) => {
    const location = section === "rooms" ? row : section === "timetable" && row.room && typeof row.room === "object" ? row.room as Row : null;
    const point = location ? mapPoint(location) : null;
    const campus = point ? campusFor(point) : null;
    const rowTerm = `${String(row.academicYear)} / ${String(row.semester)}`;
    return (!campus || campus.id === campusId)
      && JSON.stringify(row).toLowerCase().includes(search.trim().toLowerCase())
      && (statusFilter === "all" || row.status === statusFilter)
      && (section !== "timetable" || (termFilter === "all" || termFilter === rowTerm) && (dayFilter === "all" || Number(dayFilter) === Number(row.dayOfWeek)));
  });
  const pageCount = Math.max(1, Math.ceil(rows.length / 25));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice((currentPage - 1) * 25, currentPage * 25);
  const roomLocations = (data?.rooms || []).map(mapPoint).filter((point): point is MapPoint => point !== null);
  const selectedPoint = editor ? mapPoint(editor) : null;
  const statuses = section === "students" ? ["active", "pending", "inactive"] : section === "bookings" ? ["pending", "confirmed", "cancelled"] : section === "timetable" || section === "announcements" ? ["draft", "published"] : [];
  const timetableTerms = section === "timetable" ? [...new Set((data?.timetable || []).map((row) => `${String(row.academicYear)} / ${String(row.semester)}`))].sort() : [];
  const canEdit = (section !== "students" && section !== "programmes") || data?.staff.role === "admin";
  const tableColumnCount = section === "students" || section === "timetable" ? 6 : section === "overview" ? 0 : columns[section].length + 1;
  const pending = data?.bookings.filter((row) => row.status === "pending" && new Date(String(row.startTime)) > new Date()) ?? [];
  const term = search.trim().toLowerCase();
  const globalResults = term && data ? ([["rooms", "Rooms"], ["students", "Students"], ["courses", "Courses"], ["bookings", "Bookings"]] as const)
    .flatMap(([key, group]) => data[key].filter((row) => JSON.stringify(row).toLowerCase().includes(term)).slice(0, 3).map((row) => ({ key, group, row })))
    .slice(0, 7) : [];
  const stats = [
    { label: "Lecture rooms", value: data?.rooms.filter((row) => row.spaceType === "lecture_room").length ?? 0, icon: Building2, target: "rooms" },
    { label: "Active students", value: data?.students.filter((row) => row.status === "active").length ?? 0, icon: Users, target: "students" },
    { label: "Pending bookings", value: pending.length, icon: CalendarDays, target: "bookings" },
    { label: "Published classes", value: data?.timetable.filter((row) => row.status === "published").length ?? 0, icon: BookOpen, target: "timetable" },
  ] as const;
  function changeField(field: Field, value: unknown) {
    setEditor((current) => current ? { ...current, [field.key]: value, ...(section === "timetable" && field.key === "department" ? { course: "", lecturerId: "" } : {}),
      ...(section === "timetable" && field.key === "course" ? { lecturerId: "" } : {}),
      ...(section === "programmes" && field.key === "department" ? { courses: [] } : {}),
      ...(section === "students" && field.key === "program" ? { mainCourse: "", electiveCourses: [] } : {}),
      ...(section === "students" && field.key === "mainCourse" ? {
        electiveCourses: (Array.isArray(current?.electiveCourses) ? current.electiveCourses : []).filter((course) => course !== value),
      } : {}),
      ...(section === "rooms" && field.key === "spaceType" && !hasTeachingProperties(value) ? { capacity: 0, equipment: "" } : {}) } : null);
  }
  function sourceRows(field: Field) {
    const records = field.source ? data?.[field.source] || [] : [];
    if (section === "programmes" && field.source === "courses") return records.filter((row) => {
      const department = row.department;
      return (department && typeof department === "object" ? (department as Row)._id : department) === editor?.department;
    });
    if (section === "students" && field.source === "courses") {
      const programme = data?.programmes.find((row) => row.code === editor?.program);
      const programmeCourses = new Set((Array.isArray(programme?.courses) ? programme.courses : []).map((course) =>
        typeof course === "object" && course ? (course as Row)._id : String(course)));
      return records.filter((row) => programmeCourses.has(row._id) && (field.key !== "electiveCourses" || row._id !== editor?.mainCourse));
    }
    if (section !== "timetable") return records;
    if (field.source === "rooms") return records.filter((row) => {
      const point = mapPoint(row);
      return row.isAvailable && ["lecture_room", "laboratory", "seminar_room"].includes(String(row.spaceType)) && point && campusFor(point)?.id === campusId;
    });
    if (field.source === "courses") return records.filter((row) => {
      const department = row.department;
      return (department && typeof department === "object" ? (department as Row)._id : department) === editor?.department;
    });
    if (field.source === "lecturers") return records.filter((row) =>
      Array.isArray(row.courses) && row.courses.map(String).includes(String(editor?.course)));
    return records;
  }

  return (
    <div className="portal-content">
        {(loadError || (error && !editor)) && <div role="alert" className="form-error central-error">{error && !editor ? error : loadError}{data && <span> Showing the last loaded data.</span>}<button type="button" className="secondary-button" onClick={() => { setLoading(true); void load(); }} disabled={loading}>Retry</button></div>}
          <div className="page-heading">
            <div><div className="eyebrow">UNIVERSITY OF ZAMBIA / {section === "overview" ? "WORKSPACE" : "CAMPUS RECORDS"}</div><h1>{title}</h1><p>{descriptions[section]}</p></div>
            <div className="heading-actions">
              {(section === "rooms" || section === "timetable") && <label className="form-field"><span>Campus</span><select aria-label="Campus" disabled={working} value={campusId} onChange={(event) => { setCampusId(event.target.value as CampusId); setPage(1); if (editor && section === "rooms") setEditor({ ...editor, latitude: "", longitude: "" }); if (editor && section === "timetable") setEditor({ ...editor, room: "" }); }}>{campuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label>}
              <button className="secondary-button" onClick={() => { setLoading(true); void load(); }} disabled={loading}>{loading ? <Loader2 size={16} className="spin" /> : <RefreshCw size={16} />}Refresh</button>
              {section !== "overview" && <button className="secondary-button" disabled={!rows.length || loading} onClick={() => exportCsv(`unza-${section}.csv`, [columns[section].map((key) => labels[key] || key), ...rows.map((row) => columns[section].map((key) => key === "dayOfWeek" ? ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][Number(row[key])] : display(row[key])))])}><Download size={16} />Export CSV</button>}
              {(section === "students" || section === "courses") && data?.staff.role === "admin" && <button className="secondary-button" disabled={working || loading} onClick={() => setImporting(section)}><Download size={16} />Import from API</button>}
              {section === "rooms" && data?.staff.role === "admin" && <button className="secondary-button" disabled={working || loading} onClick={() => setImportingLocations(true)}><Download size={16} />Import locations</button>}
              {section === "timetable" && data?.staff.role === "admin" && <button className="secondary-button" disabled={working || loading} onClick={() => setScheduling(true)}><CalendarDays size={16} />Smart auto-allocate</button>}
              {section === "timetable" && data?.staff.role === "admin" && <button className="secondary-button" disabled={working || loading} onClick={() => setSchoolScheduling(true)}><CalendarDays size={16} />School-wide scheduler</button>}
              {section !== "overview" && section !== "bookings" && canEdit && <button className="primary-button" disabled={!data || working} onClick={() => edit()}>+ Add {section === "timetable" ? "allocation" : recordLabel}</button>}
            </div>
          </div>
          {notice && <div role="status" className="campus-notice">{notice}</div>}
          {!data && loading && <p role="status">Loading campus workspace…</p>}
          {data && <div className="central-record-search"><Search size={18} /><input ref={searchInput} type="search" aria-label="Search campus records" placeholder={section === "overview" ? "Search students, courses, rooms and bookings..." : `Search ${title.toLowerCase()}...`} value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} /><kbd>Ctrl K</kbd></div>}
          {search && section === "overview" && <section className="central-overview-results" aria-label="Matching campus records">{globalResults.length ? globalResults.map(({ key, group, row }) => <button key={`${key}-${row._id}`} onClick={() => navigate(key)}><span><strong>{display(row.name ?? row.title ?? row.studentId ?? row.user)}</strong><small>{group}</small></span><ArrowUpRight size={16} /></button>) : <p>No matching records found.</p>}</section>}

          {section === "overview" && data && <>
            <section className="central-welcome"><div><span className="central-kicker">SERVICE AND EXCELLENCE</span><h2>One university.<br />A connected workspace.</h2><p>From student registration to the next lecture, keep your campus moving with accurate records and clear decisions.</p><Link className="central-welcome-link" href="/?section=timetable">Open timetable <ArrowUpRight size={17} /></Link></div><div className="central-welcome-summary"><GraduationCap size={38} /><strong>{data.departments.length} schools</strong><span>{data.programmes.length} study programmes</span><span>{data.courses.length} course records</span></div></section>
            <div className="stats-grid">
              {stats.map(({ label, value, icon: Icon, target }) => <button key={label} className="stat-card campus-stat-card" onClick={() => navigate(target)}><div className="stat-top"><span>{label}</span><span className="stat-icon"><Icon size={16} /></span></div><strong className="campus-stat-value">{value}</strong><small className="text-link">View details <ArrowUpRight size={13} /></small></button>)}
            </div>
            <section className="central-module-grid" aria-label="University workspaces">
              {[
                { label: "Registration review", detail: "Verify pending student accounts and programme assignments.", href: "/admissions", icon: Users, admin: true },
                { label: "Academic records", detail: "Manage teaching terms, enrollments and verified result releases.", href: "/academic-records", icon: GraduationCap, admin: true },
                { label: "Quizzes & examinations", detail: "Plan in-person exams and timed online assessments.", href: "/assessments", icon: ClipboardList, admin: false },
                { label: "Staff & lecturer access", detail: "Manage university accounts and role-based access.", href: "/staff", icon: Users, admin: true },
              ].filter((item) => !item.admin || data.staff.role === "admin").map(({ label, detail, href, icon: Icon }) => <Link href={href} key={href} className="central-module-card"><span className="central-module-icon"><Icon size={21} /></span><ArrowUpRight size={17} /><h2>{label}</h2><p>{detail}</p></Link>)}
            </section>
            <div className="bottom-grid">
              <section className="dealer-panel">
                <div className="panel-heading"><div><h2>Booking approval queue</h2><p>Requests await staff approval. Pending requests reserve their timeslot.</p></div><button className="text-link" onClick={() => navigate("bookings")}>All bookings<ArrowUpRight size={15} /></button></div>
                <div className="campus-list">
                  {pending.slice(0, 6).map((row) => <div className="campus-queue" key={row._id}><div><strong>{display(row.title)}</strong><small>{display(row.user)} · {display(row.room)}</small></div><button className="secondary-button" onClick={() => navigate("bookings")}>Review</button></div>)}
                  {!pending.length && <div className="empty-state"><h3>You’re all caught up</h3><p>No bookings awaiting approval.</p></div>}
                </div>
              </section>
              <section className="dealer-panel">
                <div className="panel-heading"><div><h2>Campus readiness</h2><p>Maintain the foundations for reliable student services.</p></div></div>
                <ul className="central-readiness">{[
                  { label: "Academic catalogue", ready: data.departments.length > 0 && data.courses.length > 0, detail: `${data.courses.length} course records` },
                  { label: "Mapped teaching spaces", ready: data.rooms.some((row) => { const point = mapPoint(row); return row.isAvailable && hasTeachingProperties(row.spaceType) && point && campusFor(point); }), detail: "Verify capacity and equipment before use" },
                  { label: "Published teaching", ready: data.timetable.some((row) => row.status === "published"), detail: "Only enrolled sections are personalized" },
                  { label: "Integration key", ready: data.integrationConfigured, detail: "Configuration only; not a connectivity check" },
                ].map(({ label, ready, detail }) => <li key={label}><CheckCircle2 size={18} className={ready ? "is-ready" : ""} /><div><strong>{label}</strong><small>{detail}</small></div><span>{ready ? "Present" : "Review"}</span></li>)}</ul>
                <div className="campus-panel-action"><button className="primary-button" onClick={() => navigate("timetable")}>Manage timetable</button></div>
              </section>
            </div>
            {data.staff.role === "admin" && <DemographicAnalytics />}
          </>}

          {section !== "overview" && data && <section className={`dealer-panel ${section === "timetable" ? "timetable-panel" : section === "students" ? "student-table-panel" : ""}`}>
            {statuses.length > 0 && <div className="campus-table-toolbar">
              <div className="campus-table-toolbar-summary"><strong>{rows.length} {section === "students" ? (rows.length === 1 ? "student account" : "student accounts") : (rows.length === 1 ? "record" : "records")}</strong><small>Refreshes every 15 seconds while this page is visible.</small></div>
              <label className="form-field"><span>Filter by status</span><select aria-label="Filter by status" value={statusFilter} onChange={(event) => { setStatusFilter(event.target.value); setPage(1); }}><option value="all">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{status}</option>)}</select></label>
            </div>}
            {section === "timetable" && <>
              <div className="timetable-summary" aria-label="Timetable summary">
                <div><span>Scheduled sessions</span><strong>{data.timetable.length}</strong></div>
                <div><span>Drafts to review</span><strong>{data.timetable.filter((row) => row.status === "draft").length}</strong></div>
                <div><span>Published sessions</span><strong>{data.timetable.filter((row) => row.status === "published").length}</strong></div>
                <div><span>Enrolled students</span><strong>{new Set(data.timetable.flatMap((row) => Array.isArray(row.studentIds) ? row.studentIds.map(String) : [])).size}</strong></div>
              </div>
              <div className="timetable-filters">
                <label className="form-field"><span>Academic term</span><select aria-label="Filter by academic term" value={termFilter} onChange={(event) => { setTermFilter(event.target.value); setPage(1); }}><option value="all">All terms</option>{timetableTerms.map((term) => <option key={term} value={term}>{term}</option>)}</select></label>
                <label className="form-field"><span>Teaching day</span><select aria-label="Filter by teaching day" value={dayFilter} onChange={(event) => { setDayFilter(event.target.value); setPage(1); }}><option value="all">All days</option>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, index) => <option key={day} value={index}>{day}</option>)}</select></label>
              </div>
              <p className="campus-info"><strong>Workflow:</strong> select the student’s main and elective courses, sync enrollments, generate enrollment-based sections, assign lecturers, then publish. Drafts stay private; published sessions appear in student timetables. All times are Africa/Lusaka.</p>
            </>}
            {section === "rooms" && <p className="campus-info">The selected campus filters mapped locations and room choices. Unverified legacy locations remain visible for correction. Only available lecture_room spaces can be booked by students.</p>}
            {section === "programmes" && <p className="campus-info">Programmes are grouped under their school.</p>}
            {section === "courses" && <p className="campus-info">Programme catalogue entries mirror advertised study programmes. Other entries may be individual modules.</p>}
            {section === "students" && !canEdit && <p className="campus-info">Only administrators may create, edit or deactivate student accounts.</p>}
            <div className="table-scroll"><table className={section === "timetable" ? "timetable-table" : section === "students" ? "student-table" : undefined}><thead><tr>{section === "timetable" ? <><th>Course & section</th><th>Day & time</th><th>Location & lecturer</th><th>Roster</th><th>Status</th></> : section === "students" ? <><th>Student</th><th>Contact</th><th>Study details</th><th>Course assignment</th><th>Account</th></> : columns[section].map((key) => <th key={key}>{labels[key] || key}</th>)}<th>Actions</th></tr></thead><tbody>
              {visibleRows.map((row) => section === "timetable" ? <tr key={row._id}>
                <td><div className="stacked-cell"><strong>{display(row.course)}</strong><small>{display(row.department)}</small><small>{display(row.cohort)} · {String(row.academicYear)} / Semester {String(row.semester)}</small></div></td>
                <td><div className="timetable-time"><strong>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][Number(row.dayOfWeek)]}</strong><span>{row.startTime as string}–{row.endTime as string}</span></div></td>
                <td><div className="stacked-cell"><strong>{display(row.room)}</strong><small>{display(row.lecturer)}</small>{row.startsOn && row.endsOn ? <small>{String(row.startsOn)} – {String(row.endsOn)}</small> : null}</div></td>
                <td><div className="stacked-cell"><strong>{Array.isArray(row.studentIds) ? row.studentIds.length : Number(row.classSize) || 0} students</strong><small>{row.enrollmentManaged === true ? "Enrollment-based section" : "Manual allocation"}</small></div></td>
                <td><span className={`status-badge ${badgeTone[String(row.status)] || ""}`}><i />{display(row.status)}</span></td>
                <td><div className="table-actions">{canEdit && <><button className="text-link" disabled={working} onClick={() => edit(row)}>Review</button><button className="text-link danger-link" disabled={working} onClick={() => remove(row)}>Delete</button></>}</div></td>
              </tr> : section === "students" ? <tr key={row._id}>
                <td>
                  <div className="student-identity">
                    <span className="student-avatar" aria-hidden="true">{initials(row.name)}</span>
                    <div><strong>{display(row.name)}</strong><small>{display(row.studentId)}</small></div>
                  </div>
                </td>
                <td>
                  <div className="student-contact">
                    {row.email ? <a href={`mailto:${String(row.email)}`}>{display(row.email)}</a> : <span>—</span>}
                    <small>{display(row.phone)}</small>
                  </div>
                </td>
                <td>
                  <div className="student-study-details">
                    <strong>{display(data?.programmes.find((programme) => programme.code === row.program)?.name ?? row.program)}</strong>
                    <small>{display(row.department)}{row.year ? ` · Year ${display(row.year)}` : ""}</small>
                    <small>{row.campus ? `${display(row.campus)} campus` : "Campus not assigned"}</small>
                  </div>
                </td>
                <td>
                  <div className="student-courses">
                    <span className="student-course-label">Main course</span>
                    <strong>{display(row.mainCourse)}</strong>
                    <span className="student-elective-count" title={display(row.electiveCourses)}>{Array.isArray(row.electiveCourses) ? row.electiveCourses.length : 0} elective{Array.isArray(row.electiveCourses) && row.electiveCourses.length === 1 ? "" : "s"}</span>
                  </div>
                </td>
                <td>
                  <div className="student-account">
                    <span className={`status-badge ${badgeTone[String(row.status)] || ""}`}><i />{display(row.status)}</span>
                    {row.alumniVerified === true && <span className="student-verification"><CheckCircle2 size={13} />Verified alumnus</span>}
                    {row.passwordSetupRequired === true && <small className="password-setup-note">Password setup required</small>}
                    {row.loginDisabled === true && <small className="student-signin-note">Sign-in disabled</small>}
                  </div>
                </td>
                <td><div className="table-actions">{canEdit && <button className="student-review-button" disabled={working} onClick={() => edit(row)}>{registrationReview ? "Review" : "Edit"}</button>}</div></td>
              </tr> : <tr key={row._id}>{columns[section].map((key) => <td key={key}>{key === "status" || key === "priority" ? <><span className={`status-badge ${badgeTone[String(row[key])] || ""}`}><i />{display(row[key])}</span>{key === "status" && row.passwordSetupRequired === true && <small className="password-setup-note">Password setup required</small>}</> : key === "dayOfWeek" ? ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][Number(row[key])] : (key === "startTime" || key === "endTime") && section === "bookings" ? new Date(String(row[key])).toLocaleString("en-GB", { timeZone: "Africa/Lusaka" }) : display(row[key])}</td>)}              <td><div className="table-actions">{section === "bookings" ? row.status !== "cancelled" && new Date(String(row.startTime)) > new Date() && <>{row.status === "pending" && <button className="text-link" disabled={working} onClick={() => bookingStatus(row, "confirmed")}>Approve</button>}<button className="text-link" disabled={working} onClick={() => bookingStatus(row, "cancelled")}>Cancel</button></> : canEdit && <><button className="text-link" disabled={working} onClick={() => edit(row)}>Edit</button><button className="text-link" disabled={working} onClick={() => remove(row)}>Delete</button></>}</div></td></tr>)}
              {!rows.length && <tr><td colSpan={tableColumnCount}><div className="empty-state"><h3>{loading ? "Loading…" : "No records found"}</h3>{!loading && <p>{search || statusFilter !== "all" ? "Try a different search or status filter." : section === "bookings" ? "Student room requests will appear here." : "Add your first record to get started."}</p>}</div></td></tr>}
            </tbody></table></div>
            <div className="table-note">{rows.length} {rows.length === 1 ? "record" : "records"} <span>Changes sync to the student app immediately.</span></div>
            {pageCount > 1 && <nav className="campus-pagination" aria-label="Records pagination"><button className="secondary-button" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Previous</button><span role="status">Page {currentPage} of {pageCount} · {(currentPage - 1) * 25 + 1}–{Math.min(currentPage * 25, rows.length)} of {rows.length}</span><button className="secondary-button" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Next</button></nav>}
          </section>}

      <Dialog open={!!editor} onOpenChange={(open) => { if (!open && !working) setEditor(null); }}>
        <DialogContent className={`dealer-dialog record-dialog ${section === "rooms" ? "campus-room-dialog" : ""}`} showCloseButton={!working} onEscapeKeyDown={(event) => { if (working) event.preventDefault(); }} onInteractOutside={(event) => { if (working) event.preventDefault(); }}>
          <DialogTitle>{editor?._id ? "Edit" : "Add"} {section === "rooms" ? "room / location" : section === "timetable" ? "allocation" : recordLabel}</DialogTitle>
          <DialogDescription>{section === "rooms" ? "Choose a verified map location so students can find this space and navigate to it." : section === "timetable" || section === "announcements" ? "Drafts stay private. Published records are visible in the student app." : "Save campus records to the shared student-app database."}</DialogDescription>
          {editor && <form onSubmit={save}>
            {section === "rooms" && <><label className="form-field"><span>Campus</span><select aria-label="Room campus" disabled={working} value={campusId} onChange={(event) => { setCampusId(event.target.value as CampusId); setEditor({ ...editor, latitude: "", longitude: "" }); }}>{campuses.map((campus) => <option key={campus.id} value={campus.id}>{campus.name}</option>)}</select></label><LocationPicker value={selectedPoint} locations={roomLocations} campusId={campusId} disabled={working} onChange={(point) => setEditor((current) => current ? { ...current, ...point } : null)} /></>}
            {section === "students" && Boolean(editor._id) && data?.students.find((student) => student._id === editor._id)?.passwordSetupRequired === true && <p className="import-policy-note">This imported account needs a password before activation.</p>}
            {section === "students" && <p className="campus-info">School and campus are assigned automatically. Select one main course and at least four distinct electives from the selected programme.</p>}
            <fieldset disabled={working} className="campus-form-grid">{(fields[section] || []).filter((field) => section !== "rooms" || !["capacity", "equipment"].includes(field.key) || hasTeachingProperties(editor.spaceType)).map((field) => <label key={field.key} className={`form-field ${field.type === "textarea" ? "full-width" : ""}`}><span>{field.type === "password" && !editor._id ? "Password (10+ characters)" : field.label}</span>
              {field.type === "checkbox" ? <input type="checkbox" checked={Boolean(editor[field.key])} onChange={(event) => changeField(field, event.target.checked)} /> :
                field.type === "multiselect" ? <CourseSelection label={field.label} courses={sourceRows(field)} selected={Array.isArray(editor[field.key]) ? (editor[field.key] as string[]) : []} minimum={section === "students" && field.key === "electiveCourses" ? 4 : 0} onChange={(selected) => changeField(field, selected)} /> :
                field.options || field.source ? <select aria-label={field.label} required={field.required !== false} value={String(editor[field.key] ?? "")} onChange={(event) => changeField(field, field.key === "dayOfWeek" ? Number(event.target.value) : event.target.value)}><option value="">Select…</option>{field.source === "programmes" && Boolean(editor.program) && !data?.programmes.some((row) => row.code === editor.program) && <option value={String(editor.program)}>Legacy: {String(editor.program)}</option>}{field.source ? sourceRows(field).map((row) => <option key={row._id} value={field.source === "programmes" ? String(row.code) : row._id}>{display(row)}{field.source === "programmes" ? ` (${String(row.campus)})` : ""}</option>) : field.options?.map((option, index) => <option key={option} value={field.key === "dayOfWeek" ? index : option}>{option.replaceAll("_", " ")}</option>)}</select> :
                  field.type === "textarea" ? <textarea required={field.required !== false} value={String(editor[field.key] ?? "")} onChange={(event) => changeField(field, event.target.value)} rows={3} /> :
                    <input type={field.type || "text"} min={field.min} max={field.max} step={field.key === "latitude" || field.key === "longitude" ? "any" : field.type === "number" ? 1 : undefined} required={field.required !== false || (field.type === "password" && !editor._id)} minLength={field.type === "password" ? 10 : undefined} autoComplete={field.type === "password" ? "new-password" : undefined} value={String(editor[field.key] ?? "")} onChange={(event) => changeField(field, field.type === "number" && event.target.value !== "" ? Number(event.target.value) : event.target.value)} />}
            </label>)}</fieldset>
            {error && <div role="alert" className="form-error">{error}</div>}
            <div className="dialog-actions"><button type="button" className="secondary-button" disabled={working} onClick={() => setEditor(null)}>Cancel</button><button type="submit" className="primary-button" disabled={working}>{working ? "Saving…" : "Save changes"}</button></div>
          </form>}
        </DialogContent>
      </Dialog>

      {importing && <ImportDialog resource={importing} onClose={() => setImporting(null)} onImported={(message) => { setImporting(null); setNotice(message); setError(""); setPage(1); void load(); }} />}
      {importingLocations && <LocationImportDialog campusId={campusId} onClose={() => setImportingLocations(false)} onImported={() => { setPage(1); void load(); }} />}
      {scheduling && data && <ScheduleDialog campusId={campusId}
        courses={data.courses.map((row) => ({ _id: row._id, code: String(row.code), title: String(row.title), department: typeof row.department === "object" && row.department ? String((row.department as Row)._id) : String(row.department) }))}
        departments={data.departments.map((row) => ({ _id: row._id, code: String(row.code), name: String(row.name) }))}
        rooms={data.rooms.map((row) => ({ _id: row._id, code: String(row.code), name: String(row.name) }))}
        lecturers={data.lecturers.map((row) => ({ _id: row._id, name: String(row.name), courses: Array.isArray(row.courses) ? row.courses.map(String) : [] }))}
        onClose={() => setScheduling(false)} onSaved={(message) => { setScheduling(false); setNotice(message); setError(""); void load(); }} />}
      {schoolScheduling && data && <SchoolScheduleDialog
        courses={data.courses.map((row) => ({ _id: row._id, code: String(row.code), title: String(row.title) }))}
        rooms={data.rooms.map((row) => ({ _id: row._id, code: String(row.code), name: String(row.name) }))}
        lecturers={data.lecturers.map((row) => ({ _id: row._id, name: String(row.name), courses: Array.isArray(row.courses) ? row.courses.map(String) : [] }))}
        onClose={() => setSchoolScheduling(false)} onSaved={(message) => { setSchoolScheduling(false); setNotice(message); setError(""); void load(); }} />}

    </div>
  );
}
