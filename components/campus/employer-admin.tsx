"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Company = { _id: string; name: string; email: string; industry: string; location: string; verified: boolean };
type Data = { companies: Company[] };
const input = "w-full rounded border border-slate-300 px-3 py-2";

export function EmployerAdmin() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [company, setCompany] = useState({ name: "", email: "", industry: "", location: "" });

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
    <h1 className="text-3xl font-bold">Campus sponsors</h1>
    <p>Manage companies used for campus sponsorships. Recruiter accounts and opportunities are managed on InternBridge.</p>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {!data ? <p>Loading sponsors...</p> : <>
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
      <section className="space-y-3"><h2 className="text-xl font-semibold">Companies</h2>
        {data.companies.map(c => <div key={c._id} className="flex flex-wrap items-center justify-between gap-3 rounded border p-3">
          <span>{c.name} — {c.verified ? "Approved" : "Approval revoked"}</span>
          <button type="button" disabled={busy} className="rounded border px-3 py-2" onClick={() => void submit({ type: "company", id: c._id, verified: !c.verified }, "PATCH")}>{c.verified ? "Revoke approval" : "Approve"}</button>
        </div>)}
      </section>
    </>}
  </section>;
}
