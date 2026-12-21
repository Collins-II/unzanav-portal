import { CampusShell } from "@/components/campus/shell";
import { AcademicWorkspace } from "@/components/campus/academic-workspace";
import { academicTab } from "@/lib/campus/navigation";

export const metadata = { title: "Academic records" };

export default async function AcademicRecordsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const params = await searchParams;
  return <CampusShell title="Academic records" activeHref="/academic-records" adminOnly><AcademicWorkspace tab={academicTab(params.tab)} /></CampusShell>;
}
