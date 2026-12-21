import { redirect } from "next/navigation";
import { LecturerInbox } from "@/components/campus/lecturer-inbox";
import { requireAccount } from "@/lib/server/auth";

export const metadata = { title: "Lecturer inbox" };

export default async function LecturerInboxPage() {
  const account = await requireAccount();
  if (account.role !== "lecturer") redirect("/messages");
  return <main className="dealer-main"><LecturerInbox mode="lecturer" /></main>;
}
