"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorMessage } from "@/lib/client/api";

type Kind = "graduate" | "bursary" | "resource" | "sponsorship";
type Status = "draft" | "published" | "archived";
type Row = {
  _id: string; kind: Kind; status: Status; revision: number; title: string; description: string;
  organization?: string; eligibility?: string; url?: string; deadline?: string;
  courseCode?: string; courseName?: string; company?: string; placement?: string; startsAt?: string; endsAt?: string;
};
type Data = { rows: Row[]; hasMore: boolean; companies: { _id: string; name: string; verified: boolean }[] };
type Form = {
  title: string; description: string; status: Status; organization: string; eligibility: string; url: string;
  deadline: string; courseCode: string; courseName: string; company: string; placement: string; startsAt: string; endsAt: string;
};
const labels: Record<Kind, string> = { graduate: "Graduate opportunities", bursary: "Bursaries", resource: "Exam-prep resources", sponsorship: "Sponsorships" };
const input = "mt-1 block w-full rounded border border-slate-300 px-3 py-2";
const empty = (): Form => ({ title: "", description: "", status: "draft", organization: "", eligibility: "", url: "", deadline: "", courseCode: "", courseName: "", company: "", placement: "wayfinding", startsAt: "", endsAt: "" });
function localDate(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function CampusContentAdmin() {
  const [kind, setKind] = useState<Kind>("graduate");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Data | null>(null);
  const [editing, setEditing] = useState<Row | null>(null);
  const [form, setForm] = useState<Form>(empty);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => setData(await api<Data>(`/api/campus/content?kind=${kind}&page=${page}`)), [kind, page]);
  useEffect(() => {
    let active = true;
    api<Data>(`/api/campus/content?kind=${kind}&page=${page}`).then(result => { if (active) setData(result); })
      .catch(error => { if (active) setError(errorMessage(error)); });
    return () => { active = false; };
  }, [kind, page]);

  function edit(row: Row) {
    setEditing(row);
    setForm({ ...empty(), ...row, deadline: localDate(row.deadline), startsAt: localDate(row.startsAt), endsAt: localDate(row.endsAt) });
    setError(""); setNotice("");
  }
  function reset() { setEditing(null); setForm(empty()); }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setBusy(true); setError(""); setNotice("");
    try {
      const common = { kind, title: form.title, description: form.description, status: form.status };
      const content = kind === "sponsorship"
        ? { ...common, company: form.company, placement: form.placement, startsAt: new Date(form.startsAt).toISOString(), endsAt: new Date(form.endsAt).toISOString() }
        : kind === "resource"
          ? { ...common, courseCode: form.courseCode, courseName: form.courseName, url: form.url }
          : { ...common, organization: form.organization, eligibility: form.eligibility, url: form.url, deadline: new Date(form.deadline).toISOString() };
      await api("/api/campus/content", { method: editing ? "PATCH" : "POST", body: editing ? { id: editing._id, revision: editing.revision, content } : content });
      setNotice("Saved."); reset(); await load();
    } catch (error) { setError(errorMessage(error)); }
    finally { setBusy(false); }
  }
  const field = (key: keyof Form, label: string, type = "text", maxLength?: number) => <label className="block">{label}
    {type === "textarea"
      ? <textarea required maxLength={maxLength} className={input} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} />
      : <input required type={type} maxLength={maxLength} className={input} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} />}
  </label>;

  return <div className="mx-auto max-w-5xl space-y-5 p-6">
    <h1 className="text-3xl font-bold">Opportunities & campus content</h1>
    <p>Manage external opportunities, approved learning links and labelled campus sponsorships. Review content and permissions before publishing.</p>
    <nav aria-label="Content categories" className="flex flex-wrap gap-2">
      {(Object.keys(labels) as Kind[]).map(item => <button key={item} type="button" disabled={busy} aria-pressed={kind === item} className={`rounded border px-3 py-2 ${kind === item ? "bg-emerald-700 text-white" : ""}`} onClick={() => { if (kind === item && page === 1) return; setKind(item); setPage(1); setData(null); setError(""); setNotice(""); reset(); }}>{labels[item]}</button>)}
    </nav>
    {error && <p role="alert" className="rounded bg-red-50 p-3 text-red-800">{error}</p>}
    {notice && <p role="status" className="rounded bg-green-50 p-3 text-green-800">{notice}</p>}
    {!data && error && <button type="button" className="rounded border px-3 py-2" onClick={() => { setError(""); void load().catch(error => setError(errorMessage(error))); }}>Retry loading</button>}
    {!data && !error && <p role="status">Loading content...</p>}
    {data && <>
      <form className="space-y-3 rounded border bg-white p-4" onSubmit={event => void save(event)}>
        <h2 className="text-xl font-semibold">{editing ? "Edit" : "Add"} {labels[kind]}</h2>
        {field("title", kind === "sponsorship" ? "Sponsorship message" : "Title", "text", 200)}
        {field("description", "Description", "textarea", 5000)}
        {(kind === "graduate" || kind === "bursary") && <>{field("organization", "Organization", "text", 160)}{field("eligibility", "Eligibility (informational)", "textarea", 2000)}{field("deadline", "Application deadline (your local time)", "datetime-local")}</>}
        {kind === "resource" && <>{field("courseCode", "Course code", "text", 40)}{field("courseName", "Course name", "text", 200)}</>}
        {kind !== "sponsorship" && field("url", "External HTTPS link", "url", 2048)}
        {kind === "sponsorship" && <>
          <label className="block">Company<select required className={input} value={form.company} onChange={event => setForm({ ...form, company: event.target.value })}>
            <option value="">Select a company</option>{data.companies.map(company => <option key={company._id} value={company._id}>{company.name}{company.verified ? "" : " (approval revoked)"}</option>)}
          </select></label>
          <label className="block">Placement<select className={input} value={form.placement} onChange={event => setForm({ ...form, placement: event.target.value })}>
            <option value="wayfinding">Campus wayfinding</option><option value="timetable">Timetable</option><option value="notices">Campus notices</option>
          </select></label>
          {field("startsAt", "Start (your local time)", "datetime-local")}{field("endsAt", "End (your local time)", "datetime-local")}
          <p className="text-sm text-slate-600">Sponsors are labelled and shown only during this interval while the company remains approved.</p>
        </>}
        <label className="block">Visibility<select className={input} value={form.status} onChange={event => setForm({ ...form, status: event.target.value as Status })}>
          <option value="draft">Draft</option><option value="published">Published</option><option value="archived">Archived</option>
        </select></label>
        <div className="flex gap-2"><button disabled={busy} className="rounded bg-emerald-700 px-4 py-2 text-white disabled:opacity-50">{editing ? "Save changes" : "Add item"}</button>
          {editing && <button type="button" disabled={busy} className="rounded border px-4 py-2" onClick={reset}>Cancel edit</button>}</div>
      </form>
      <section className="space-y-2"><h2 className="text-xl font-semibold">Saved items</h2>
        {data.rows.length === 0 && <p>No items on this page.</p>}
        {data.rows.map(row => <div key={row._id} className="rounded border bg-white p-4">
          <p className="font-semibold">{row.title} · {row.status}</p>
          <p className="whitespace-pre-wrap text-sm">{row.description}</p>
          <p className="text-sm">{row.organization || (row.company ? data.companies.find(company => company._id === row.company)?.name : "")}{row.courseCode ? ` · ${row.courseCode} ${row.courseName}` : ""}{row.placement ? ` · ${row.placement}` : ""}</p>
          <button type="button" disabled={busy} className="mt-2 rounded border px-3 py-1" onClick={() => edit(row)}>Edit</button>
        </div>)}
      </section>
      <div className="flex items-center gap-3"><button type="button" disabled={busy || page === 1} className="rounded border px-3 py-1 disabled:opacity-50" onClick={() => { reset(); setData(null); setPage(page - 1); }}>Previous</button><span>Page {page}</span>
        <button type="button" disabled={busy || !data.hasMore} className="rounded border px-3 py-1 disabled:opacity-50" onClick={() => { reset(); setData(null); setPage(page + 1); }}>Next</button></div>
    </>}
  </div>;
}
