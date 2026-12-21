import { CampusShell } from "@/components/campus/shell";
import { StaffWorkspace } from "@/components/campus/settings-panel";
import { requireStaff } from "@/lib/server/auth";

export const metadata = { title: "Staff & lecturer access" };

export default async function StaffPage() {
  const me = await requireStaff();
  return <CampusShell title="Staff & lecturer access" activeHref="/staff" adminOnly>
    <StaffWorkspace meId={me.id} />
  </CampusShell>;
}
