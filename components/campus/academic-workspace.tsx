import Link from "next/link";
import { BookOpen, GraduationCap, Users } from "lucide-react";
import { EnrollmentAdmin } from "@/components/campus/enrollment-admin";
import { GradeImport } from "@/components/campus/grade-import";
import { AcademicImport } from "@/components/campus/academic-import";
import type { AcademicTab } from "@/lib/campus/navigation";

const tabs = [
  { id: "enrollments", label: "Terms & enrollments", icon: Users },
  { id: "results", label: "Course results", icon: BookOpen },
  { id: "averages", label: "Verified averages", icon: GraduationCap },
] as const;

export function AcademicWorkspace({ tab }: { tab: AcademicTab }) {
  return <div className="portal-content">
    <div className="page-heading"><div><div className="eyebrow">ACADEMIC ADMINISTRATION</div><h1>Academic records</h1><p>Manage teaching terms, course registration and verified result releases.</p></div><Link href="/assessments" className="secondary-button">Quizzes & examinations</Link></div>
    <nav className="central-tabs" aria-label="Academic record workspaces">{tabs.map(({ id, label, icon: Icon }) => <Link key={id} href={`/academic-records?tab=${id}`} aria-current={tab === id ? "page" : undefined}><Icon size={17} />{label}</Link>)}</nav>
    <div className="central-module-panel">
      {tab === "enrollments" ? <EnrollmentAdmin /> : tab === "results" ? <GradeImport /> : <AcademicImport />}
    </div>
    {tab === "results" && <aside className="central-scope-note"><strong>Result release is not transcript certification.</strong><p>This workspace imports authoritative results. It does not calculate degree classifications or issue certified transcripts.</p></aside>}
  </div>;
}
