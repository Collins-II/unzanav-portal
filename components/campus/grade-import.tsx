"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage, exportCsv } from "@/lib/client/api";

type Row = { studentId: string; courseCode: string; courseName: string; academicYear: string; semester: string; grade: string; mark: string };
type Batch = { _id: string; rows: Row[]; source: string; status: "draft" | "released" | "discarded"; createdAt: string; releasedAt?: string };

export function GradeImport() {
  const [batches, setBatches] = useState<Batch[] | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    const data = await api<{ batches: Batch[] }>("/api/campus/grades");
    setBatches(data.batches);
  }, []);
  useEffect(() => {
    let active = true;
    api<{ batches: Batch[] }>("/api/campus/grades")
      .then(data => { if (active) setBatches(data.batches); })
      .catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, []);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    setBusy(true); setError(""); setNotice("");
    try {
      if (file.size > 128 * 1024) throw new Error("CSV exceeds the 128 KiB limit.");
      const result = await api<{ count: number }>("/api/campus/grades", { body: { csv: await file.text(), source } });
      setFile(null); setSource(""); form.reset();
      setNotice(`${result.count} results imported as a draft. Review every row before releasing.`);
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function release(batch: Batch) {
    if (!window.confirm(`Release ${batch.rows.length} results from ${batch.source}? This makes them visible to the relevant students and replaces earlier results for the same course and term.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/grades", { method: "PATCH", body: { id: batch._id, confirmed: true } });
      setNotice("Results released to the relevant students.");
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function discard(batch: Batch) {
    if (!window.confirm(`Discard the draft from ${batch.source}? It cannot be released afterwards.`)) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/grades", { method: "DELETE", body: { id: batch._id, confirmed: true } });
      setNotice("Draft discarded. Its batch remains in the audit history.");
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-5xl space-y-4 p-6">
    <h2 className="text-2xl font-bold">Course result imports</h2>
    <p>Upload an authoritative UTF-8 CSV with the exact header <code>studentId,courseCode,courseName,academicYear,semester,grade,mark</code>. Mark may be blank; up to 500 results per file. No C.A or standing is calculated.</p>
    <p>Imports remain private drafts until released. Releasing a later result for the same student, course, year and semester replaces the displayed result; batches remain in the audit history.</p>
    <button type="button" className="secondary-button" onClick={() => exportCsv("unza-results-template.csv", [["studentId", "courseCode", "courseName", "academicYear", "semester", "grade", "mark"]])}>Download CSV template</button>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    <form onSubmit={submit} className="space-y-4 rounded-lg border p-5">
      <label className="block font-medium">CSV file<input required type="file" accept=".csv,text/csv" className="mt-1 block w-full" onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
      <label className="block font-medium">Source reference<input required minLength={5} maxLength={200} value={source} onChange={event => setSource(event.target.value)} className="mt-1 block w-full rounded border p-2" placeholder="Registrar export reference" /></label>
      <button disabled={busy || !file || source.trim().length < 5} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Import draft</button>
    </form>
    <h3 className="text-xl font-semibold">Recent batches</h3>
    {!batches && !error && <p role="status">Loading batches...</p>}
    {batches?.length === 0 && <p>No result batches imported yet.</p>}
    {batches?.map(batch => <details key={batch._id} className="rounded-lg border bg-white p-4">
      <summary className="cursor-pointer font-semibold">{batch.source} · {batch.rows.length} results · {batch.status} · {new Date(batch.createdAt).toLocaleString()}</summary>
      <div className="mt-4 overflow-x-auto"><table className="w-full text-left text-sm">
        <thead><tr><th>Student ID</th><th>Course</th><th>Year</th><th>Semester</th><th>Grade</th><th>Mark</th></tr></thead>
        <tbody>{batch.rows.map(row => <tr key={JSON.stringify([row.studentId, row.courseCode, row.academicYear, row.semester])}>
          <td className="p-2">{row.studentId}</td><td className="p-2">{row.courseCode} · {row.courseName}</td>
          <td className="p-2">{row.academicYear}</td><td className="p-2">{row.semester}</td><td className="p-2">{row.grade}</td><td className="p-2">{row.mark || "—"}</td>
        </tr>)}</tbody>
      </table></div>
      {batch.status === "draft" && <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" disabled={busy} onClick={() => void release(batch)} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Review complete and release</button>
        <button type="button" disabled={busy} onClick={() => void discard(batch)} className="rounded border px-4 py-2 disabled:opacity-50">Discard draft</button>
      </div>}
      {batch.releasedAt && <p className="mt-3 text-sm text-slate-600">Released {new Date(batch.releasedAt).toLocaleString()}</p>}
    </details>)}
    {batches && batches.length === 20 && <p>Showing the 20 most recent batches.</p>}
  </section>;
}
