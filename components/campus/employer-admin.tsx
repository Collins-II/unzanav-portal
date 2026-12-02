"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Company = { _id: string; name: string; email: string; industry: string; location: string; verified: boolean };
type Employer = { _id: string; name: string; email: string; active: boolean; company: { _id: string; name: string; verified: boolean } | null };
type Data = { companies: Company[]; employers: Employer[] };
const input = "w-full rounded border border-slate-300 px-3 py-2";

export function EmployerAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState({ name: "", email: "", industry: "", location: "" });
  const [employer, setEmployer] = useState({ name: "", email: "", password: "", company: "" });
  const [assignments, setAssignments] = useState<Record<string, string>>({});
  const [passwords, setPasswords] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    try { setData(await api<Data>("/api/campus/employers")); setError(""); }
    catch (error) { setError(errorMessage(error)); }
  }, []);
  useEffect(() => {
    let active = true;
    api<Data>("/api/campus/employers")
      .then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, []);

  async function submit(body: object, method = "POST") {
    setBusy(true); setError(""); setNotice("");
    try {
      await api("/api/campus/employers", { method, body });
      setNotice("Changes saved.");
      await load();
      return true;
    } catch (error) { setError(errorMessage(error)); return false; }
    finally { setBusy(false); }
  }

  return <section className="mx-auto max-w-5xl space-y-8 p-6">
    <h1 className="text-3xl font-bold">Companies & employer accounts</h1>
    <p>Administrators approve companies, create separate employer accounts and control company assignments. Deliver passwords through a secure channel.</p>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {!data ? <p>Loading accounts...</p> : <>
      <form className="space-y-3 rounded border p-4" onSubmit={async event => {
        event.preventDefault();
        if (await submit({ type: "company", ...company })) setCompany({ name: "", email: "", industry: "", location: "" });
      }}>
        <h2 className="text-xl font-semibold">Approve company</h2>
        {(["name", "email", "industry", "location"] as const).map(key => <label key={key} className="block capitalize">{key}
          <input className={input} type={key === "email" ? "email" : "text"} required value={company[key]} onChange={event => setCompany({ ...company, [key]: event.target.value })} />
        </label>)}
        <button disabled={busy} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Approve company</button>
      </form>
      <form className="space-y-3 rounded border p-4" onSubmit={async event => {
        event.preventDefault();
        if (await submit({ type: "employer", ...employer })) setEmployer({ name: "", email: "", password: "", company: "" });
      }}>
        <h2 className="text-xl font-semibold">Create employer account</h2>
        {(["name", "email", "password"] as const).map(key => <label key={key} className="block capitalize">{key}
          <input className={input} type={key === "password" ? "password" : key === "email" ? "email" : "text"} autoComplete={key === "password" ? "new-password" : "off"} minLength={key === "password" ? 12 : undefined} required value={employer[key]} onChange={event => setEmployer({ ...employer, [key]: event.target.value })} />
        </label>)}
        <label className="block">Company<select className={input} required value={employer.company} onChange={event => setEmployer({ ...employer, company: event.target.value })}>
          <option value="">Select an approved company</option>{data.companies.filter(c => c.verified).map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
        </select></label>
        <button disabled={busy} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">Create account</button>
      </form>
      <section className="space-y-3"><h2 className="text-xl font-semibold">Companies</h2>
        {data.companies.map(c => <div key={c._id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3">
          <span>{c.name} — {c.verified ? "Approved" : "Approval revoked"}</span>
          <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={() => void submit({ type: "company", id: c._id, verified: !c.verified }, "PATCH")}>{c.verified ? "Revoke approval" : "Approve"}</button>
        </div>)}
      </section>
      <section className="space-y-3"><h2 className="text-xl font-semibold">Employer accounts</h2>
        {data.employers.map(account => <form key={account._id} className="space-y-2 rounded border p-3" onSubmit={async event => {
          event.preventDefault();
          const nextPassword = passwords[account._id];
          if (await submit({ id: account._id, company: assignments[account._id] || account.company?._id, active: account.active, ...(nextPassword ? { password: nextPassword } : {}) }, "PATCH")) {
            setPasswords(current => ({ ...current, [account._id]: "" }));
          }
        }}>
          <p className="font-semibold">{account.name} — {account.email} ({account.active ? "Active" : "Inactive"})</p>
          <label className="block">Company<select className={input} required value={assignments[account._id] || account.company?._id || ""} onChange={event => setAssignments({ ...assignments, [account._id]: event.target.value })}>
            <option value="">Select an approved company</option>{data.companies.filter(c => c.verified).map(c => <option key={c._id} value={c._id}>{c.name}</option>)}
          </select></label>
          <label className="block">Reset password (optional)<input className={input} type="password" autoComplete="new-password" minLength={12} value={passwords[account._id] || ""} onChange={event => setPasswords({ ...passwords, [account._id]: event.target.value })} /></label>
          <div className="flex gap-2"><button disabled={busy} className="rounded border px-3 py-2">Save assignment</button>
            <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={() => void submit({ id: account._id, company: assignments[account._id] || account.company?._id, active: !account.active }, "PATCH")}>{account.active ? "Deactivate" : "Activate"}</button></div>
        </form>)}
      </section>
    </>}
  </section>;
}
