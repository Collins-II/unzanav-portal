import { CampusContentAdmin } from "@/components/campus/content-admin";
import { CampusShell } from "@/components/campus/shell";

export const metadata = { title: "Learning & sponsorships" };
export default function CampusContentPage() {
  return <CampusShell title="Learning & sponsorships" activeHref="/campus-content" adminOnly><div className="central-module-panel"><CampusContentAdmin /></div></CampusShell>;
}
