import { CampusShell } from "@/components/campus/shell";
import { CampusDashboard } from "@/components/campus-dashboard";

export const metadata = { title: "Registration review" };

export default function AdmissionsPage() {
  return <CampusShell title="Registration review" activeHref="/admissions" adminOnly>
    <aside className="central-scope-note"><strong>Student account registration</strong><p>Review pending student accounts, verify programme assignments and set up access. Account activation is not an academic admissions decision; application scoring, offers and fee clearance are not implemented.</p></aside>
    <CampusDashboard initialSection="students" initialStatus="pending" registrationReview />
  </CampusShell>;
}
