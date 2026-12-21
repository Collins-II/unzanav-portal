"use client";

import { useState } from "react";
import { api, errorMessage, exportCsv } from "@/lib/client/api";

export function AcademicImport() {
  const [file, setFile] = useState<File | null>(null);
  const [source, setSource] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return;
    const form = event.currentTarget;
    setBusy(true); setError(""); setNotice("");
    try {
      if (file.size > 128 * 1024) throw new Error("CSV exceeds the 128 KiB limit.");
      const result = await api<{ imported: number }>("/api/campus/academic-import", {
        body: { csv: await file.text(), source, confirmed },
      });
      setNotice(`${result.imported} academic records imported and marked verified.`);
      setFile(null); setConfirmed(false); setSource("");
      form.reset();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-3xl space-y-4 p-6">
    <h2 className="text-2xl font-bold">Verified cumulative averages</h2>
    <p>Upload an authoritative UTF-8 CSV with the exact header <code>studentId,cumulativeAverage</code> and up to 500 active students. C.A must be on the 0–5 scale. Existing C.A values are replaced.</p>
    <p>Students can privately view imported C.A and separately choose whether to share it on their profile or use it for matching. This does not calculate or update course results.</p>
    <button type="button" className="secondary-button" onClick={() => exportCsv("unza-averages-template.csv", [["studentId", "cumulativeAverage"]])}>Download CSV template</button>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    <form onSubmit={submit} className="space-y-4 rounded-lg border p-5">
      <label className="block font-medium">CSV file<input required type="file" accept=".csv,text/csv" className="mt-1 block w-full" onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
      <label className="block font-medium">Source reference<input required minLength={5} maxLength={200} value={source} onChange={event => setSource(event.target.value)} className="mt-1 block w-full rounded border p-2" placeholder="Registrar export reference" /></label>
      <label className="flex items-start gap-2"><input required type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} /><span>I verified this file against the authoritative academic source and am authorized to import it.</span></label>
      <button disabled={busy || !file || !confirmed || source.trim().length < 5} className="rounded bg-primary px-4 py-2 text-primary-foreground disabled:opacity-50">{busy ? "Importing..." : "Import verified records"}</button>
    </form>
  </section>;
}
