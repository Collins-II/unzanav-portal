"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { UserPlus } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/client/api";
import { teachingTypes, type ScheduleResult } from "@/lib/campus/scheduler";

type Preview = ScheduleResult & {
  previewId: string; expiresAt: string; demands: { course: string; cohort: string }[];
};
type Option = { _id: string; code: string; name?: string; title?: string };
type Lecturer = { _id: string; name: string; courses: string[] };
type LecturerCatalogue = { programmes: { _id: string; code: string; name: string; courses: { _id: string }[] }[] };
type JobProgress = { percent: number; message: string; estimatedSecondsRemaining: number | null };
type JobResponse = { status: "queued" | "running"; jobId?: string; progress?: JobProgress } | {
  status: "completed"; result: Preview; progress?: JobProgress;
} | { status: "failed"; error: string; progress?: JobProgress };

function initialLecturerAssignments(preview: Preview, lecturers: Lecturer[]) {
  return Object.fromEntries(
    [...new Set(preview.demands.map((demand) => demand.course))].flatMap((course) => {
      const first = lecturers.find((lecturer) => lecturer.courses.includes(course));
      return first ? [[course, first._id]] : [];
    }),
  );
}

export function SchoolScheduleDialog({ courses, rooms, lecturers, onClose, onSaved }: {
  courses: Option[]; rooms: Option[]; lecturers: Lecturer[]; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [academicYear, setAcademicYear] = useState(String(new Date().getFullYear()));
  const [semester, setSemester] = useState("1");
  const [classSize, setClassSize] = useState(60);
  const [weeklySessions, setWeeklySessions] = useState(2);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [roomType, setRoomType] = useState<(typeof teachingTypes)[number]>("lecture_room");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [working, setWorking] = useState(false);
  const [jobProgress, setJobProgress] = useState<JobProgress | null>(null);
  const [error, setError] = useState("");
  const [lecturerOptions, setLecturerOptions] = useState(lecturers);
  const [lecturerAssignments, setLecturerAssignments] = useState<Record<string, string>>({});
  const [creatingLecturerFor, setCreatingLecturerFor] = useState<string | null>(null);
  const [allocationSearch, setAllocationSearch] = useState("");
  const [allocationDay, setAllocationDay] = useState("all");
  const days = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
  const label = (options: Option[], id: string) => {
    const option = options.find((item) => item._id === id);
    return option ? `${option.code} - ${option.title || option.name || ""}` : id;
  };
  async function generate(event: React.FormEvent) {
    event.preventDefault(); setWorking(true); setError("");
    setJobProgress({ percent: 0, message: "Starting timetable planner...", estimatedSecondsRemaining: null });
    try {
      const started = await api<JobResponse>("/api/campus/auto-allocate/school", {
        body: { academicYear, semester, classSize, weeklySessions, durationMinutes, roomType },
      });
      if (!("jobId" in started)) throw new Error("The timetable planner could not start.");
      const deadline = Date.now() + 10 * 60 * 1000;
      while (Date.now() < deadline) {
        await new Promise((resolve) => window.setTimeout(resolve, 1500));
        const status = await api<JobResponse>(`/api/campus/auto-allocate/school?jobId=${started.jobId}`);
        if (status.progress) setJobProgress(status.progress);
        if (status.status === "completed") {
          setLecturerAssignments(initialLecturerAssignments(status.result, lecturerOptions));
          setPreview(status.result);
          return;
        }
        if (status.status === "failed") throw new Error(status.error);
      }
      throw new Error("The timetable planner is still running. Keep this page open and retry the preview.");
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setWorking(false); }
  }
  const remainingEstimate = jobProgress?.estimatedSecondsRemaining;
  const estimateLabel = remainingEstimate === null || remainingEstimate === undefined
    ? "Estimating remaining time..."
    : remainingEstimate < 1 ? "Finishing up..."
      : `About ${remainingEstimate < 60 ? `${remainingEstimate} sec` : `${Math.ceil(remainingEstimate / 60)} min`} remaining`;
  const previewCourses = preview ? [...new Set(preview.demands.map((row) => row.course))] : [];
  const assignedCourses = previewCourses.filter((course) => lecturerAssignments[course]).length;
  const allocationQuery = allocationSearch.trim().toLowerCase();
  const filteredAllocations = preview?.allocations.filter((row) => {
    const haystack = `${label(courses, row.course)} ${row.cohort} ${label(rooms, row.room)} ${days[row.dayOfWeek]}`.toLowerCase();
    return (!allocationQuery || haystack.includes(allocationQuery)) && (allocationDay === "all" || row.dayOfWeek === Number(allocationDay));
  }) ?? [];
  async function save() {
    if (!preview) return;
    setWorking(true); setError("");
    try {
      const result = await api<{ created: number }>("/api/campus/auto-allocate", {
        method: "PATCH", body: { previewId: preview.previewId, allowPartial: false, lecturerAssignments },
      });
      onSaved(`${result.created} allocations saved as drafts. Assign lecturers and verify teaching requirements before publishing.`);
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setWorking(false); }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !working) onClose(); }}>
    <DialogContent className="dealer-dialog record-dialog campus-import-dialog" showCloseButton={!working}
      onEscapeKeyDown={(event) => { if (working) event.preventDefault(); }} onInteractOutside={(event) => { if (working) event.preventDefault(); }}>
      <DialogTitle>School-wide timetable scheduler</DialogTitle>
      <DialogDescription>Plan all enrolled courses across both campuses. Teaching drafts take priority; conflicting room bookings are cancelled only when a draft is published.</DialogDescription>
      {!preview ? <form onSubmit={generate}>
        <p className="campus-info">The same assumptions below apply to every course. Suitable seminar rooms may be used when a lecture room is unavailable. Lecturers are inherited where possible and otherwise assigned before publication. Mixed-campus course rosters cannot be planned by this scheduler. Academic term dates, complete enrollments and verified rooms are required.</p>
        <fieldset disabled={working} className="campus-form-grid">
          <label className="form-field"><span>Academic year</span><input required maxLength={30} value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} /></label>
          <label className="form-field"><span>Semester</span><input required maxLength={30} value={semester} onChange={(event) => setSemester(event.target.value)} /></label>
          <label className="form-field"><span>Maximum students per section</span><input required type="number" min={1} max={10000} value={classSize} onChange={(event) => setClassSize(Number(event.target.value))} /></label>
          <label className="form-field"><span>Sessions per week</span><input required type="number" min={1} max={5} value={weeklySessions} onChange={(event) => setWeeklySessions(Number(event.target.value))} /></label>
          <label className="form-field"><span>Session duration (minutes)</span><input required type="number" min={30} max={240} step={30} value={durationMinutes} onChange={(event) => setDurationMinutes(Number(event.target.value))} /></label>
          <label className="form-field"><span>Room type</span><select value={roomType} onChange={(event) => setRoomType(event.target.value as typeof roomType)}>{teachingTypes.map((type) => <option key={type} value={type}>{type.replaceAll("_", " ")}</option>)}</select></label>
        </fieldset>
        {working && jobProgress && <section className="schedule-job-progress" role="status" aria-live="polite">
          <div><strong>{jobProgress.message}</strong><span>{Math.round(jobProgress.percent)}%</span></div>
          <progress max={100} value={jobProgress.percent} aria-label="Timetable planning progress" />
          <small>{estimateLabel}</small>
        </section>}
        {error && <section className="schedule-error-state" role="alert">
          <strong>{error.includes("academic term") ? "Academic term setup required" : "Preview could not be generated"}</strong>
          <p>{error}</p>
          {error.includes("academic term") && <Link className="text-link" href="/academic-records" onClick={onClose}>Open academic records to add the term and teaching dates</Link>}
        </section>}
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={working} onClick={onClose}>Cancel</button><button className="primary-button" disabled={working}>{working ? "Planning..." : "Generate school-wide preview"}</button></div>
      </form> : <>
        <div className="schedule-result-summary" role="status">
          <div><span>Sessions</span><strong>{preview.metrics.scheduled} / {preview.metrics.requested}</strong><small>allocated</small></div>
          <div><span>Courses</span><strong>{previewCourses.length}</strong><small>in this preview</small></div>
          <div><span>Seat use</span><strong>{preview.metrics.roomUtilisationPercent}%</strong><small>of selected room capacity</small></div>
          <div><span>Student travel</span><strong>{preview.metrics.estimatedWalkingMinutes.toLocaleString()} min</strong><small>estimated total changeover</small></div>
        </div>
        <div className="schedule-result-meta">
          <span className={preview.unscheduled.length ? "schedule-health warning" : "schedule-health ready"}>
            {preview.unscheduled.length ? "Needs revision" : "Complete preview"}
          </span>
          <small>Expires at {new Date(preview.expiresAt).toLocaleTimeString()}</small>
        </div>
        <details className="schedule-notes">
          <summary>Planning notes ({preview.warnings.length})</summary>
          <ul>{preview.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
        </details>
        <section className="schedule-section-heading">
          <div><strong>Lecturer assignments</strong><p>The first eligible lecturer is preselected for each course. Use the dropdown to change the assignment.</p></div>
          <span>{assignedCourses}/{previewCourses.length} assigned</span>
        </section>
        <progress className="schedule-assignment-progress" max={previewCourses.length || 1} value={assignedCourses} aria-label="Lecturer assignment progress" />
        <div className="campus-form-grid schedule-lecturer-grid">{previewCourses.map((courseId) => {
          const eligibleLecturers = lecturerOptions.filter((lecturer) => lecturer.courses.includes(courseId));
          return <div className="schedule-lecturer-field" key={courseId}>
            <label className="form-field">
              <span>{label(courses, courseId)}</span>
              <select required value={lecturerAssignments[courseId] ?? ""} onChange={(event) => setLecturerAssignments((current) => ({ ...current, [courseId]: event.target.value }))}>
                <option value="">{eligibleLecturers.length ? "Select assigned lecturer" : "No lecturer available for this course"}</option>
                {eligibleLecturers.map((lecturer) => <option key={lecturer._id} value={lecturer._id}>{lecturer.name}</option>)}
              </select>
            </label>
            {!eligibleLecturers.length && <button type="button" className="schedule-add-lecturer" onClick={() => setCreatingLecturerFor(courseId)}>
              <UserPlus size={14} /> Create lecturer for this course
            </button>}
          </div>;
        })}</div>
        <section className="schedule-section-heading schedule-results-heading">
          <div><strong>Generated sessions</strong><p>Review course, room, day and time before saving.</p></div>
          <div className="schedule-result-filters">
            <input type="search" aria-label="Search generated sessions" placeholder="Search course or room" value={allocationSearch} onChange={(event) => setAllocationSearch(event.target.value)} />
            <select aria-label="Filter sessions by day" value={allocationDay} onChange={(event) => setAllocationDay(event.target.value)}>
              <option value="all">All days</option>{days.slice(1, 6).map((day, index) => <option key={day} value={index + 1}>{day}</option>)}
            </select>
          </div>
        </section>
        <div className="table-scroll import-preview"><table><thead><tr><th>Course / section</th><th>Room</th><th>Day</th><th>Time</th><th>Students</th></tr></thead><tbody>
          {filteredAllocations.map((row) => <tr key={`${row.demandIndex}:${row.sectionNumber}:${row.sessionNumber}`}><td><strong>{label(courses, row.course)}</strong><small>{row.cohort} · session {row.sessionNumber}</small></td><td>{label(rooms, row.room)}</td><td><span className="schedule-day-pill">{days[row.dayOfWeek]}</span></td><td><strong>{row.startTime}-{row.endTime}</strong></td><td>{row.classSize}</td></tr>)}
          {!filteredAllocations.length && <tr><td colSpan={5} className="schedule-empty">No generated sessions match these filters.</td></tr>}
        </tbody></table></div>
        {preview.unscheduled.length > 0 && <section className="schedule-unscheduled" role="alert"><strong>{preview.unscheduled.length} session{preview.unscheduled.length === 1 ? "" : "s"} could not be allocated</strong><p>Revise room availability, section size, duration or existing allocations before saving.</p><ul>{preview.unscheduled.map((row) => <li key={`${row.demandIndex}:${row.sectionNumber}:${row.sessionNumber}`}><b>{preview.demands[row.demandIndex]?.cohort}</b>, section {row.sectionNumber}, session {row.sessionNumber}: {row.reason}</li>)}</ul></section>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="secondary-button" disabled={working} onClick={() => { setPreview(null); setError(""); setLecturerAssignments({}); setAllocationSearch(""); setAllocationDay("all"); }}>Revise assumptions</button><button className="primary-button" disabled={working || !preview.allocations.length || preview.unscheduled.length > 0 || preview.demands.some((demand) => !lecturerAssignments[demand.course])} onClick={() => void save()}>{working ? "Saving..." : "Save allocations as drafts"}</button></div>
      </>}
    </DialogContent>
    {creatingLecturerFor && <CreateLecturerDialog
      course={courses.find((item) => item._id === creatingLecturerFor) ?? { _id: creatingLecturerFor, code: creatingLecturerFor }}
      onClose={() => setCreatingLecturerFor(null)}
      onCreated={(lecturer) => {
        setLecturerOptions((current) => [...current, lecturer]);
        setLecturerAssignments((current) => ({ ...current, [creatingLecturerFor]: lecturer._id }));
        setCreatingLecturerFor(null);
      }}
    />}
  </Dialog>;
}

function CreateLecturerDialog({ course, onClose, onCreated }: {
  course: Option; onClose: () => void; onCreated: (lecturer: Lecturer) => void;
}) {
  const [catalogue, setCatalogue] = useState<LecturerCatalogue | null>(null);
  const [programme, setProgramme] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    api<LecturerCatalogue>("/api/campus?view=lecturer-catalogue")
      .then((result) => {
        if (!active) return;
        setCatalogue(result);
        const matching = result.programmes.filter((item) => item.courses.some((entry) => entry._id === course._id));
        setProgramme(matching[0]?._id ?? "");
      })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, [course._id]);
  const matchingProgrammes = catalogue?.programmes.filter((item) =>
    item.courses.some((entry) => entry._id === course._id)) ?? [];
  async function create(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      const created = await api<{ id: string; name: string; courses: string[] }>("/api/staff", {
        body: {
          name: form.get("name"),
          email: form.get("email"),
          password: form.get("password"),
          role: "lecturer",
          programmes: programme ? [programme] : [],
          courses: [course._id],
        },
      });
      onCreated({ _id: created.id, name: created.name, courses: created.courses });
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setBusy(false);
    }
  }
  return <Dialog open onOpenChange={(open) => { if (!open && !busy) onClose(); }}>
    <DialogContent className="dealer-dialog record-dialog schedule-lecturer-dialog" showCloseButton={!busy}
      onEscapeKeyDown={(event) => { if (busy) event.preventDefault(); }}
      onInteractOutside={(event) => { if (busy) event.preventDefault(); }}>
      <DialogTitle>Create lecturer</DialogTitle>
      <DialogDescription>Add an active lecturer account and assign it to {course.code}{course.title ? ` — ${course.title}` : ""}.</DialogDescription>
      <form onSubmit={create}>
        <div className="schedule-course-lock"><strong>Course assignment</strong><span>{course.code}{course.title ? ` — ${course.title}` : ""}</span><small>This course is preselected and required.</small></div>
        <fieldset className="campus-form-grid" disabled={busy}>
          <label className="form-field"><span>Full name</span><input name="name" required minLength={2} maxLength={100} autoComplete="name" /></label>
          <label className="form-field"><span>University email</span><input name="email" type="email" required autoComplete="email" /></label>
          <label className="form-field"><span>Temporary password</span><input name="password" type="password" required minLength={10} maxLength={200} autoComplete="new-password" /><small>Share securely; the lecturer should change it after signing in.</small></label>
          <label className="form-field"><span>Teaching programme</span><select required value={programme} disabled={!matchingProgrammes.length} onChange={(event) => setProgramme(event.target.value)}>
            <option value="">Select programme containing this course</option>
            {matchingProgrammes.map((item) => <option key={item._id} value={item._id}>{item.code} — {item.name}</option>)}
          </select></label>
        </fieldset>
        {!catalogue && !error && <p className="muted-line" role="status">Loading programme assignments...</p>}
        {catalogue && !matchingProgrammes.length && <p className="form-error" role="alert">This course is not assigned to a study programme. Add it to the programme catalogue before creating its lecturer.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions">
          <button type="button" className="secondary-button" disabled={busy} onClick={onClose}>Cancel</button>
          <button className="primary-button" disabled={busy || !programme}><UserPlus size={15} />{busy ? "Creating..." : "Create and assign lecturer"}</button>
        </div>
      </form>
    </DialogContent>
  </Dialog>;
}
