import Link from "next/link";
import { redirect } from "next/navigation";
import { CampusSettingsPanel } from "@/components/campus/settings-panel";
import { requireAccount } from "@/lib/server/auth";

export const metadata = { title: "Lecturer account settings" };

export default async function LecturerSettingsPage() {
  const account = await requireAccount();
  if (account.role !== "lecturer") redirect("/admin/settings");
  return <main className="dealer-main"><Link href="/lecturer/inbox" className="text-link">Back to lecturer inbox</Link><CampusSettingsPanel me={account} /></main>;
}
