import { CampusSettingsPanel } from "@/components/campus/settings-panel";
import { requireStaff } from "@/lib/server/auth";
import { CampusShell } from "@/components/campus/shell";

export const metadata = { title: "University settings" };

export default async function SettingsPage() {
  const me = await requireStaff();
  return <CampusShell title="Account & settings" activeHref="/admin/settings"><CampusSettingsPanel me={me} /></CampusShell>;
}