import { LecturerInbox } from "@/components/campus/lecturer-inbox";
import { CampusShell } from "@/components/campus/shell";

export const metadata = { title: "Lecturer messages" };

export default async function MessagesPage() {
  return <CampusShell title="Lecturer messages" activeHref="/messages"><LecturerInbox mode="staff" /></CampusShell>;
}