"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Application = { _id: string; studentId?: string; studentName?: string; companyName?: string; internshipTitle?: string; status: string; completionVerifiedAt?: string };
type Result = { applications: Application[]; page: number; total: number };

export function InternshipCompletions() {
  const [data, setData] = useState<Result | null>(null);
  const [page, setPage] = useState(1);
  const [state, setState] = useState<"pending" | "confirmed">("pending");
  const [revoking, setRevoking] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    try { setData(await api<Result>(`/api/campus/internship-completions?page=${page}&state=${state}`)); setError(""); }
    catch (error) { setError(errorMessage(error)); }
  }, [page, state]);
  useEffect(() => {
    let active = true;
    api<Result>(`/api/campus/internship-completions?page=${page}&state=${state}`)
      .then(result => { if (active) { setData(result); setError(""); } })
      .catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, [page, state]);

  async function confirm(id: string) {
    if (!window.confirm("Have you independently confirmed that this student completed this internship? An accepted offer alone is not proof.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/internship-completions", { method: "POST", body: { applicationId: id, confirmed: true } });
      setNotice("Completion confirmed. The student can now review this company.");
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  async function revoke(id: string) {
    if (!window.confirm("Revoke this confirmation? Its linked review will be hidden from public listings and ratings.")) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/internship-completions", { method: "PATCH", body: { applicationId: id, confirmed: true, reason } });
      setRevoking(null); setReason("");
      setNotice("Confirmation revoked. Linked reviews are hidden unless the completion is confirmed again.");
      await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-5xl space-y-4 p-6">
    <h2 className="text-2xl font-bold">Internship completion verification</h2>
    <p>Independently verify completion with the student and company before confirming. An accepted offer does not prove completion.</p>
    <div className="flex gap-2" aria-label="Completion state">
      {(["pending", "confirmed"] as const).map(value => <button key={value} type="button" aria-pressed={state === value}
        className={`rounded border px-3 py-2 ${state === value ? "bg-slate-800 text-white" : ""}`}
        onClick={() => { setState(value); setPage(1); setData(null); setRevoking(null); setReason(""); }}>
        {value === "pending" ? "Awaiting confirmation" : "Confirmed"}
      </button>)}
    </div>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {!data ? <p>Loading applications...</p> : <>
      {data.applications.length === 0 && <p>No {state === "pending" ? "unconfirmed" : "confirmed"} applications on this page.</p>}
      {data.applications.map(application => <div key={application._id} className="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4">
        <div><p className="font-semibold">{application.studentName || "Student unavailable"} ({application.studentId || "ID unavailable"})</p>
          <p>{application.internshipTitle || "Internship unavailable"} — {application.companyName || "Company unavailable"}</p>
          <p className="text-sm text-slate-600">Application {application._id} · {application.status.replaceAll("_", " ")}</p></div>
        {state === "pending" ? <button type="button" disabled={busy || !application.studentName || !application.companyName || !application.internshipTitle}
          className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50" onClick={() => void confirm(application._id)}>Confirm completion</button>
          : revoking === application._id ? <div className="w-full space-y-2">
            <label className="block text-sm font-medium" htmlFor={`reason-${application._id}`}>Reason for revocation (required)</label>
            <textarea id={`reason-${application._id}`} value={reason} onChange={event => setReason(event.target.value)} maxLength={500} className="w-full rounded border p-2" />
            <div className="flex gap-2"><button type="button" disabled={busy || reason.trim().length < 5} onClick={() => void revoke(application._id)} className="rounded bg-red-700 px-4 py-2 text-white disabled:opacity-50">Revoke confirmation</button>
              <button type="button" disabled={busy} onClick={() => { setRevoking(null); setReason(""); }} className="rounded border px-4 py-2">Cancel</button></div>
          </div> : <button type="button" disabled={busy} onClick={() => { setRevoking(application._id); setReason(""); }} className="rounded border border-red-700 px-4 py-2 text-red-700">Revoke</button>}
      </div>)}
      <div className="flex items-center gap-3">
        <button type="button" disabled={page === 1 || busy} onClick={() => setPage(page - 1)} className="rounded border px-3 py-2 disabled:opacity-50">Previous</button>
        <span>Page {page} · {data.total} {state === "pending" ? "awaiting confirmation" : "confirmed"}</span>
        <button type="button" disabled={page * 50 >= data.total || busy} onClick={() => setPage(page + 1)} className="rounded border px-3 py-2 disabled:opacity-50">Next</button>
      </div>
    </>}
  </section>;
}
