"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Enrollment = {
  _id: string; academicYear: string; semester: string; carryOver: boolean;
  student: { studentId: string; name: string } | null;
  course: { code: string; title: string } | null;
};
type Term = { _id: string; academicYear: string; semester: string; startsOn: string; endsOn: string };

export function EnrollmentAdmin() {
  const [rows, setRows] = useState<Enrollment[]>([]);
  const [terms, setTerms] = useState<Term[]>([]);
  const [studentId, setStudentId] = useState("");
  const [courseCode, setCourseCode] = useState("");
  const [academicYear, setAcademicYear] = useState("");
  const [semester, setSemester] = useState("");
  const [enrollmentTerm, setEnrollmentTerm] = useState("");
  const [carryOver, setCarryOver] = useState(false);
  const [startsOn, setStartsOn] = useState("");
  const [endsOn, setEndsOn] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    const [data, termData] = await Promise.all([
      api<{ enrollments: Enrollment[] }>("/api/campus/enrollments", { timeoutMs: 30000 }), api<{ terms: Term[] }>("/api/campus/terms", { timeoutMs: 30000 }),
    ]);
    setRows(data.enrollments); setTerms(termData.terms); setLoaded(true);
  }, []);
  useEffect(() => {
    let active = true;
    Promise.all([api<{ enrollments: Enrollment[] }>("/api/campus/enrollments", { timeoutMs: 30000 }), api<{ terms: Term[] }>("/api/campus/terms", { timeoutMs: 30000 })])
      .then(([data, termData]) => { if (active) { setRows(data.enrollments); setTerms(termData.terms); setLoaded(true); } })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const selectedTerm = terms.find((term) => term._id === enrollmentTerm);
      if (!selectedTerm) throw new Error("Select an existing academic term before adding an enrollment.");
      await api("/api/campus/enrollments", { body: { academicYear: selectedTerm.academicYear, semester: selectedTerm.semester, rows: [{ studentId, courseCode, carryOver }] } });
      setStudentId(""); setCourseCode(""); setCarryOver(false);
      setNotice("Enrollment saved. Generate timetable sections for this course.");
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function remove(id: string) {
    if (!window.confirm("Remove this enrollment?")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/enrollments", { method: "DELETE", body: { id } });
      setNotice("Enrollment removed."); await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  async function createTerm(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/terms", { body: { academicYear, semester, startsOn, endsOn } });
      setNotice("Academic term created. Dates cannot be edited after creation.");
      await load();
    } catch (cause) { setError(errorMessage(cause)); }
    finally { setBusy(false); }
  }
  return <section className="mx-auto max-w-5xl space-y-4 p-6">
    <h2 className="text-2xl font-bold">Course enrollments</h2>
    <p>Register each student for their actual courses, including verified carry-overs. Remove existing course allocations before changing a roster, then regenerate its sections.</p>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {error && !loaded && <button type="button" className="underline" disabled={busy} onClick={() => {
      setBusy(true); setError(""); setLoading(true);
      void load().catch((cause: unknown) => setError(errorMessage(cause))).finally(() => { setBusy(false); setLoading(false); });
    }}>Retry loading terms and enrollments</button>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    <form onSubmit={createTerm} className="grid gap-3 rounded-lg border p-5 sm:grid-cols-2">
      <h3 className="font-semibold sm:col-span-2">Create academic term</h3>
      <label>Academic year<input required maxLength={30} value={academicYear} onChange={(event) => setAcademicYear(event.target.value)} className="mt-1 block w-full rounded border p-2" placeholder="e.g. 2027" /></label>
      <label>Semester<input required maxLength={30} value={semester} onChange={(event) => setSemester(event.target.value)} className="mt-1 block w-full rounded border p-2" placeholder="e.g. 1" /></label>
      <label>First teaching date<input required type="date" value={startsOn} onChange={(event) => setStartsOn(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
      <label>Last teaching date<input required type="date" value={endsOn} onChange={(event) => setEndsOn(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
      <button disabled={busy} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Create term</button>
    </form>
    <p>{loading ? "Loading terms and enrollments..." : !loaded ? "Terms and enrollments could not be loaded." : terms.length ? terms.map((term) => `${term.academicYear} semester ${term.semester}: ${term.startsOn} to ${term.endsOn}`).join(" · ") : "No academic terms configured."}</p>
    <form onSubmit={submit} className="grid gap-3 rounded-lg border p-5 sm:grid-cols-2">
      <label>Student ID<input required maxLength={100} value={studentId} onChange={(event) => setStudentId(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
      <label>Course code<input required maxLength={100} value={courseCode} onChange={(event) => setCourseCode(event.target.value)} className="mt-1 block w-full rounded border p-2" /></label>
      <label className="sm:col-span-2">Academic term<select required disabled={loading || !loaded} value={enrollmentTerm} onChange={(event) => setEnrollmentTerm(event.target.value)} className="mt-1 block w-full rounded border p-2"><option value="">Select an existing term</option>{terms.map((term) => <option key={term._id} value={term._id}>{term.academicYear} / Semester {term.semester} ({term.startsOn} - {term.endsOn})</option>)}</select></label>
      <label className="flex items-center gap-2"><input type="checkbox" checked={carryOver} onChange={(event) => setCarryOver(event.target.checked)} /> Carry-over course</label>
      <button disabled={busy || !enrollmentTerm || !loaded} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">{busy ? "Saving..." : "Add enrollment"}</button>
    </form>
    <h3 className="text-xl font-semibold">Recent enrollments</h3>
    {loaded && <div className="overflow-x-auto"><table className="w-full text-left text-sm"><thead><tr><th>Student</th><th>Course</th><th>Term</th><th>Type</th><th>Action</th></tr></thead>
      <tbody>{rows.map((row) => <tr key={row._id}><td className="p-2">{row.student?.studentId} · {row.student?.name}</td><td className="p-2">{row.course?.code} · {row.course?.title}</td><td className="p-2">{row.academicYear} / {row.semester}</td><td className="p-2">{row.carryOver ? "Carry-over" : "Current"}</td><td className="p-2"><button type="button" disabled={busy} onClick={() => void remove(row._id)} className="underline">Remove</button></td></tr>)}</tbody>
    </table></div>}
    <p>Showing up to 50 recent enrollments. The API also accepts batches of up to 500 records.</p>
  </section>;
}
