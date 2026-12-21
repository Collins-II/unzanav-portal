import { CampusDashboard } from "@/components/campus-dashboard";
import { CampusShell } from "@/components/campus/shell";
import { campusSection, sectionHref } from "@/lib/campus/navigation";

export default async function Home({ searchParams }: { searchParams: Promise<{ section?: string; status?: string }> }) {
  const params = await searchParams;
  const section = campusSection(params.section);
  return <CampusShell title={section === "overview" ? "Overview" : "Campus records"} activeHref={sectionHref(section)}>
    <CampusDashboard key={`${section}:${params.status ?? ""}`} initialSection={section} initialStatus={params.status} />
  </CampusShell>;
}
