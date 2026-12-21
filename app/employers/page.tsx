import { EmployerAdmin } from "@/components/campus/employer-admin";
import { CampusShell } from "@/components/campus/shell";

export const metadata = { title: "Campus sponsors" };
export default function EmployersPage() {
  return <CampusShell title="Campus sponsors" activeHref="/employers" adminOnly><div className="central-module-panel"><EmployerAdmin /></div></CampusShell>;
}
