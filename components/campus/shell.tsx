import { redirect } from "next/navigation";
import { requireStaff } from "@/lib/server/auth";
import { HttpError } from "@/lib/server/http";
import { CampusWorkspace } from "@/components/campus/workspace";

export async function CampusShell({ children, title, activeHref, adminOnly = false }: {
  children: React.ReactNode; title: string; activeHref?: string; adminOnly?: boolean;
}) {
  const account = await requireStaff().catch((error: unknown) => {
    if (error instanceof HttpError && error.status === 401) redirect("/login");
    if (error instanceof HttpError && error.status === 403) redirect("/lecturer/inbox");
    throw error;
  });
  return <CampusWorkspace account={account} title={title} activeHref={activeHref}>
    {adminOnly && account.role !== "admin" ? <section className="central-access"><h1>Administrator access required</h1><p>This workspace contains restricted university records. Contact your administrator if you need access.</p></section> : children}
  </CampusWorkspace>;
}
