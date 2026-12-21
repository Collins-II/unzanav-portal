"use client";

import { useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { api, errorMessage } from "@/lib/client/api";
import { teachingTypes, type ScheduleResult } from "@/lib/campus/scheduler";

type Preview = ScheduleResult & {
  previewId: string; expiresAt: string; demands: { course: string; cohort: string }[];
};
type Option = { _id: string; code: string; name?: string; title?: string };

export function SchoolScheduleDialog({ courses, rooms, onClose, onSaved }: {
  courses: Option[]; rooms: Option[]; onClose: () => void; onSaved: (message: string) => void;
}) {
  const [academicYear, setAcademicYear] = useState(String(new Date().getFullYear()));
  const [semester, setSemester] = useState("1");
  const [classSize, setClassSize] = useState(60);
  const [weeklySessions, setWeeklySessions] = useState(2);
  const [durationMinutes, setDurationMinutes] = useState(60);
  const [roomType, setRoomType] = useState<(typeof teachingTypes)[number]>("lecture_room");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const label = (options: Option[], id: string) => {
    const option = options.find((item) => item._id === id);
    return option ? `${option.code} - ${option.title || option.name || ""}` : id;
  };
  async function generate(event: React.FormEvent) {
    event.preventDefault(); setWorking(true); setError("");
    try {
      setPreview(await api<Preview>("/api/campus/auto-allocate/school", {
        body: { academicYear, semester, classSize, weeklySessions, durationMinutes, roomType }, timeoutMs: 120000,
      }));
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setWorking(false); }
  }
  async function save() {
    if (!preview) return;
    setWorking(true); setError("");
    try {
      const result = await api<{ created: number }>("/api/campus/auto-allocate", {
        method: "PATCH", body: { previewId: preview.previewId, allowPartial: false }, timeoutMs: 120000,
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
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={working} onClick={onClose}>Cancel</button><button className="primary-button" disabled={working}>{working ? "Planning..." : "Generate school-wide preview"}</button></div>
      </form> : <>
        <div className="import-summary" role="status"><strong>{preview.metrics.scheduled}/{preview.metrics.requested} sessions allocated</strong><strong>{preview.metrics.roomUtilisationPercent}% seat utilisation</strong></div>
        {preview.warnings.map((warning) => <p className="import-policy-note" key={warning}>{warning}</p>)}
        <p>Preview expires at {new Date(preview.expiresAt).toLocaleTimeString()}.</p>
        <div className="table-scroll import-preview"><table><thead><tr><th>Course / section</th><th>Room</th><th>Day</th><th>Time</th><th>Students</th></tr></thead><tbody>
          {preview.allocations.map((row) => <tr key={`${row.demandIndex}:${row.sectionNumber}:${row.sessionNumber}`}><td>{label(courses, row.course)}<br />{row.cohort}</td><td>{label(rooms, row.room)}</td><td>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][row.dayOfWeek]}</td><td>{row.startTime}-{row.endTime}</td><td>{row.classSize}</td></tr>)}
        </tbody></table></div>
        {preview.unscheduled.length > 0 && <section role="alert"><h3>Unallocated sessions</h3><p>All sessions must be allocated before this preview can be saved.</p><ul>{preview.unscheduled.map((row) => <li key={`${row.demandIndex}:${row.sectionNumber}:${row.sessionNumber}`}>{preview.demands[row.demandIndex]?.cohort}, section {row.sectionNumber}, session {row.sessionNumber}: {row.reason}</li>)}</ul></section>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="dialog-actions"><button className="secondary-button" disabled={working} onClick={() => { setPreview(null); setError(""); }}>Revise assumptions</button><button className="primary-button" disabled={working || !preview.allocations.length || preview.unscheduled.length > 0} onClick={() => void save()}>{working ? "Saving..." : "Save allocations as drafts"}</button></div>
      </>}
    </DialogContent>
  </Dialog>;
}
