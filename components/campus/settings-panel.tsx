"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BookOpen, KeyRound, Loader2, Pencil, UserPlus, X } from "lucide-react";
import { ROLES, type AuditEntry, type Role, type StaffMember } from "@/lib/domain";
import { api, errorMessage } from "@/lib/client/api";
import { usePreferences } from "@/lib/client/preferences";

type Notice = { tone: "ok" | "error"; text: string } | null;
type Catalogue = {
  programmes: { _id: string; code: string; name: string; courses: { _id: string; code: string; title: string }[] }[];
  courses: { _id: string; code: string; title: string }[];
};

function NoticeLine({ notice }: { notice: Notice }) {
  if (!notice) return null;
  return <div className={notice.tone === "error" ? "form-error" : "form-success"} role={notice.tone === "error" ? "alert" : "status"}>{notice.text}</div>;
}

export function CampusSettingsPanel({ me }: { me: { id: string; role: Role } }) {
  return (
    <div className="portal-content">
      <div className="page-heading"><div><div className="eyebrow">UNIVERSITY OF ZAMBIA</div><h1>Account & settings</h1><p>Keep your account secure and review administrative activity.</p></div>{me.role === "admin" && <Link className="secondary-button" href="/staff">Manage staff & lecturer access</Link>}</div>
      <PasswordPanel />
      {me.role === "admin" && <AuditPanel />}
      {me.role !== "admin" && <p className="campus-info">Only administrators can add or manage staff and lecturer accounts.</p>}
      <aside className="settings-aside"><span className="local-badge"><span />CAMPUS ACCESS</span><p>Lecturers sign in with their university account and can only access their private lecturer inbox.</p></aside>
    </div>
  );
}

export function StaffWorkspace({ meId }: { meId: string }) {
  return <div className="portal-content">
    <div className="page-heading"><div><div className="eyebrow">PEOPLE & ACCESS</div><h1>Staff & lecturer access</h1><p>A central directory for university accounts, permissions and sign-in access.</p></div></div>
    <aside className="central-scope-note"><strong>Account administration, not a personnel system.</strong><p>Manage staff identities and roles here. Employment contracts, payroll, leave and performance records are not supported. Lecturer accounts currently access their private inbox and account settings only.</p></aside>
    <TeamPanel meId={meId} />
  </div>;
}

function TeamPanel({ meId }: { meId: string }) {
  const { t, locale } = usePreferences();
  const [staff, setStaff] = useState<StaffMember[] | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<string | null>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("all");
  const [renaming, setRenaming] = useState<string | null>(null);
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [newRole, setNewRole] = useState<Role>("staff");
  const [newProgrammes, setNewProgrammes] = useState<string[]>([]);
  const [newCourses, setNewCourses] = useState<string[]>([]);
  const [assigning, setAssigning] = useState<string | null>(null);
  const [assignedProgrammes, setAssignedProgrammes] = useState<string[]>([]);
  const [assignedCourses, setAssignedCourses] = useState<string[]>([]);
  const visibleStaff = staff?.filter((member) => (role === "all" || member.role === role) && `${member.name} ${member.email}`.toLowerCase().includes(search.trim().toLowerCase())) ?? [];

  const load = useCallback(async () => {
    const result = await api<StaffMember[]>("/api/staff");
    setStaff(result);
  }, []);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<StaffMember[]>("/api/staff"),
      api<Catalogue>("/api/campus?view=lecturer-catalogue"),
    ])
      .then(([result, campusCatalogue]) => {
        if (active) { setStaff(result); setCatalogue(campusCatalogue); }
      })
      .catch((error: unknown) => { if (active) setNotice({ tone: "error", text: errorMessage(error) }); });
    return () => { active = false; };
  }, []);

  async function change(id: string, body: Partial<StaffMember> & { password?: string }, message: string) {
    setBusy(true);
    setNotice(null);
    try {
      await api(`/api/staff/${id}`, { method: "PATCH", body });
      await load();
      setNotice({ tone: "ok", text: message });
      return true;
    } catch (error) {
      setNotice({ tone: "error", text: errorMessage(error) });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    setBusy(true);
    setNotice(null);
    try {
      await api("/api/staff", { body: {
        name: form.get("name"), email: form.get("email"), role: newRole, password: form.get("password"),
        programmes: newRole === "lecturer" ? newProgrammes : [],
        courses: newRole === "lecturer" ? newCourses : [],
      } });
      formElement.reset();
      setAdding(false);
      setNewRole("staff"); setNewProgrammes([]); setNewCourses([]);
      await load();
      setNotice({ tone: "ok", text: "Account added. Share the temporary password securely and ask the user to change it after signing in." });
    } catch (error) {
      setNotice({ tone: "error", text: errorMessage(error) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dealer-panel settings-panel">
      <div className="panel-heading"><div><h2>Staff and lecturer accounts</h2><p>Only administrators can manage university accounts. Lecturers can access their inbox only.</p></div>
        {!adding && <button className="secondary-button" disabled={busy || !staff} onClick={() => setAdding(true)}><UserPlus size={15} />Add account</button>}
      </div>
      {staff && <div className="central-team-search"><input type="search" className="secondary-button" aria-label="Search staff accounts" placeholder="Search name or email..." value={search} onChange={(event) => setSearch(event.target.value)} /><select aria-label="Filter staff by role" value={role} onChange={(event) => setRole(event.target.value)}><option value="all">All roles</option>{ROLES.map((value) => <option key={value} value={value}>{value === "admin" ? "Administrators" : value === "lecturer" ? "Lecturers" : "Campus staff"}</option>)}</select><span>{visibleStaff.length} of {staff.length} accounts · {staff.filter((member) => member.active).length} active</span></div>}
      {adding && <form className="inline-form" onSubmit={add}>
        <fieldset disabled={busy} className="record-fields">
          <FormField label="Full name" name="name" minLength={2} autoComplete="name" />
          <FormField label="University email" name="email" type="email" autoComplete="email" />
          <label className="form-field"><span>Account type</span><select name="role" value={newRole} required onChange={(event) => {
            setNewRole(event.target.value as Role);
            setNewProgrammes([]); setNewCourses([]);
          }}>{ROLES.map((role) => <option key={role} value={role}>{role === "admin" ? "Administrator" : role === "lecturer" ? "Lecturer" : "Campus staff"}</option>)}</select></label>
          <FormField label="Temporary password (10+ characters)" name="password" type="password" minLength={10} autoComplete="new-password" />
          {newRole === "lecturer" && <TeachingAssignmentFields catalogue={catalogue} programmes={newProgrammes} courses={newCourses}
            onProgrammesChange={setNewProgrammes} onCoursesChange={setNewCourses} />}
        </fieldset>
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => setAdding(false)}>{t("action.cancel")}</button><button className="primary-button" disabled={busy}><UserPlus size={15} />{busy ? "Saving..." : "Add account"}</button></div>
      </form>}
      <NoticeLine notice={notice} />
      <div className="table-scroll"><table>
        <thead><tr><th>Name</th><th>Role</th><th>Status</th><th>Last sign-in</th><th>Actions</th></tr></thead>
        <tbody>{visibleStaff.map((member) => (
          <tr key={member.id}>
            <td><div className="stacked-cell"><strong>{member.name}{member.id === meId && " (you)"}</strong><small>{member.email}</small></div></td>
            <td><select className="stage-select" aria-label={`Role for ${member.name}`} value={member.role} disabled={busy || member.id === meId} onChange={(event) => {
              const role = event.target.value as StaffMember["role"];
              if (role === "lecturer") {
                setAssigning(member.id); setAssignedProgrammes(member.programmes); setAssignedCourses(member.courses);
              } else void change(member.id, { role }, "Account role updated.");
            }}>
              {ROLES.map((role) => <option key={role} value={role}>{role === "admin" ? "Administrator" : role === "lecturer" ? "Lecturer" : "Campus staff"}</option>)}
            </select></td>
            <td><span className={`status-badge ${member.active ? "green" : "gray"}`}><i />{member.active ? "Active" : "Deactivated"}</span></td>
            <td>{member.lastLoginAt ? new Date(member.lastLoginAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }) : "Never"}</td>
            <td><div className="table-actions">
              <button className="icon-button" disabled={busy} aria-label={`Edit name for ${member.name}`} title="Edit name" onClick={() => { setRenaming(member.id); setResetting(null); }}><Pencil size={15} /></button>
              {member.role === "lecturer" && <button className="icon-button" disabled={busy} aria-label={`Edit teaching assignments for ${member.name}`} title="Edit programme and course assignments" onClick={() => { setAssigning(member.id); setAssignedProgrammes(member.programmes); setAssignedCourses(member.courses); }}><BookOpen size={15} /></button>}
              {member.id !== meId && <button className="small-button" disabled={busy} onClick={() => { if (window.confirm(`${member.active ? "Deactivate" : "Reactivate"} access for ${member.name}?`)) void change(member.id, { active: !member.active }, member.active ? "Account access removed." : "Account access restored."); }}>{member.active ? "Deactivate" : "Reactivate"}</button>}
              {member.id !== meId && <button className="icon-button" disabled={busy} aria-label={`Reset password for ${member.name}`} title="Reset password" onClick={() => { setResetting(member.id); setRenaming(null); }}><KeyRound size={15} /></button>}
            </div></td>
          </tr>
        ))}{staff && !visibleStaff.length && <tr><td colSpan={5}><div className="empty-state"><h3>No matching accounts</h3><p>Try a different name, email or role.</p></div></td></tr>}</tbody>
      </table></div>
      {!staff && !notice && <p className="muted-line"><Loader2 size={14} className="spin" /> Loading accounts…</p>}
      {!staff && notice?.tone === "error" && <div className="campus-panel-action"><button type="button" className="secondary-button" disabled={busy} onClick={() => { setBusy(true); void load().then(() => setNotice(null)).catch((error: unknown) => setNotice({ tone: "error", text: errorMessage(error) })).finally(() => setBusy(false)); }}>Retry loading accounts</button></div>}
      {renaming && <form className="inline-form" onSubmit={async (event) => {
        event.preventDefault();
        const name = String(new FormData(event.currentTarget).get("name") ?? "");
        if (await change(renaming, { name }, "Account name updated.")) setRenaming(null);
      }}><fieldset disabled={busy} className="record-fields"><label className="form-field"><span>Full name</span><input key={renaming} name="name" required minLength={2} maxLength={100} defaultValue={staff?.find((member) => member.id === renaming)?.name} /></label></fieldset>
        <div className="dialog-actions"><button type="button" disabled={busy} className="secondary-button" onClick={() => setRenaming(null)}>Cancel</button><button disabled={busy} className="primary-button">{busy ? "Saving..." : "Save name"}</button></div>
      </form>}
      {assigning && <form className="inline-form" onSubmit={async (event) => {
        event.preventDefault();
        if (await change(assigning, {
          role: "lecturer", programmes: assignedProgrammes, courses: assignedCourses,
        }, "Lecturer programme and course assignments updated.")) setAssigning(null);
      }}>
        <TeachingAssignmentFields catalogue={catalogue} programmes={assignedProgrammes} courses={assignedCourses}
          onProgrammesChange={setAssignedProgrammes} onCoursesChange={setAssignedCourses} />
        <div className="dialog-actions"><button type="button" disabled={busy} className="secondary-button" onClick={() => setAssigning(null)}>Cancel</button><button disabled={busy || !assignedProgrammes.length || !assignedCourses.length} className="primary-button">{busy ? "Saving..." : "Save lecturer assignments"}</button></div>
      </form>}
      {resetting && <form className="inline-form" onSubmit={async (event) => {
        event.preventDefault();
        const password = String(new FormData(event.currentTarget).get("password") ?? "");
        if (await change(resetting, { password }, "Password reset. Any account lockout has been cleared.")) setResetting(null);
      }}>
        <fieldset disabled={busy} className="record-fields"><div className="full-width"><FormField label={`New password for ${staff?.find((member) => member.id === resetting)?.name ?? "account"}`} name="password" type="password" minLength={10} autoComplete="new-password" /></div></fieldset>
        <div className="dialog-actions"><button type="button" className="secondary-button" disabled={busy} onClick={() => setResetting(null)}><X size={15} />{t("action.cancel")}</button><button className="primary-button" disabled={busy}><KeyRound size={15} />{busy ? "Saving..." : "Reset password"}</button></div>
      </form>}
    </section>
  );
}

function TeachingAssignmentFields({ catalogue, programmes, courses, onProgrammesChange, onCoursesChange }: {
  catalogue: Catalogue | null; programmes: string[]; courses: string[];
  onProgrammesChange: (ids: string[]) => void; onCoursesChange: (ids: string[]) => void;
}) {
  const selectedProgrammes = new Set(programmes);
  const availableCourses = catalogue?.programmes.filter((programme) => selectedProgrammes.has(programme._id))
    .flatMap((programme) => programme.courses ?? []) ?? [];
  const uniqueCourses = [...new Map(availableCourses.map((course) => [course._id, course])).values()];
  function toggle(selected: string[], id: string) {
    return selected.includes(id) ? selected.filter((value) => value !== id) : [...selected, id];
  }
  return <div className="full-width campus-teaching-assignments">
    <span className="form-field-label">Teaching programmes</span>
    <div className="course-selection-list">{catalogue?.programmes.map((programme) => <label key={programme._id} className={`course-selection-option ${selectedProgrammes.has(programme._id) ? "selected" : ""}`}>
      <input type="checkbox" checked={selectedProgrammes.has(programme._id)} onChange={() => {
        const next = toggle(programmes, programme._id);
        const allowed = new Set(catalogue.programmes.filter((row) => next.includes(row._id)).flatMap((row) => row.courses.map((course) => course._id)));
        onProgrammesChange(next); onCoursesChange(courses.filter((course) => allowed.has(course)));
      }} />
      <span><strong>{programme.code}</strong><small>{programme.name}</small></span>
    </label>)}</div>
    <span className="form-field-label">Teaching courses</span>
    <div className="course-selection-list">{uniqueCourses.map((course) => <label key={course._id} className={`course-selection-option ${courses.includes(course._id) ? "selected" : ""}`}>
      <input type="checkbox" checked={courses.includes(course._id)} onChange={() => onCoursesChange(toggle(courses, course._id))} />
      <span><strong>{course.code}</strong><small>{course.title}</small></span>
    </label>)}</div>
    {!uniqueCourses.length && <p className="course-selection-empty">Choose one or more teaching programmes first.</p>}
  </div>;
}

function FormField({ label, name, type = "text", minLength, autoComplete }: { label: string; name: string; type?: string; minLength?: number; autoComplete?: string }) {
  return <label className="form-field"><span>{label}</span><input name={name} type={type} required minLength={minLength} autoComplete={autoComplete} /></label>;
}

function PasswordPanel() {
  const { t } = usePreferences();
  const [notice, setNotice] = useState<Notice>(null);
  const [saving, setSaving] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if (form.get("next") !== form.get("confirm")) {
      setNotice({ tone: "error", text: "The new passwords don't match." });
      return;
    }
    setSaving(true);
    setNotice(null);
    try {
      await api("/api/account/password", { body: { current: form.get("current"), next: form.get("next") } });
      formElement.reset();
      setNotice({ tone: "ok", text: "Password changed." });
    } catch (error) {
      setNotice({ tone: "error", text: errorMessage(error) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="dealer-panel settings-panel">
      <div className="panel-heading"><div><h2>{t("settings.password")}</h2><p>Use at least 10 characters. A passphrase works well.</p></div></div>
      <form onSubmit={submit}>
        <div className="record-fields">
          <div className="full-width"><FormField label="Current password" name="current" type="password" autoComplete="current-password" /></div>
          <FormField label="New password" name="next" type="password" minLength={10} autoComplete="new-password" />
          <FormField label="Confirm new password" name="confirm" type="password" minLength={10} autoComplete="new-password" />
        </div>
        <NoticeLine notice={notice} />
        <div className="dialog-actions"><button className="primary-button" disabled={saving}>{saving ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}{t("settings.password")}</button></div>
      </form>
    </section>
  );
}

function AuditPanel() {
  const { t, locale } = usePreferences();
  const [entries, setEntries] = useState<AuditEntry[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    api<AuditEntry[]>("/api/audit?scope=campus")
      .then((result) => { if (active) setEntries(result); })
      .catch((cause: unknown) => { if (active) setError(errorMessage(cause)); });
    return () => { active = false; };
  }, []);

  return (
    <section className="dealer-panel settings-panel">
      <div className="panel-heading"><div><h2>{t("settings.audit")}</h2><p>The latest staff-account and lecturer-message activity.</p></div></div>
      {error && <div className="form-error" role="alert">{error}</div>}
      <ul className="audit-list">
        {(entries ?? []).map((entry) => <li key={entry.id}><span><strong>{entry.actor}</strong> {entry.summary}</span><small>{new Date(entry.createdAt).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" })}</small></li>)}
      </ul>
      {entries && !entries.length && <p className="muted-line">No activity recorded yet.</p>}
    </section>
  );
}
