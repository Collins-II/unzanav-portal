import Link from "next/link";
import { CampusContentAdmin } from "@/components/campus/content-admin";

export default function CampusContentPage() {
  return <main className="dealer-main">
    <Link href="/" className="text-link">Back to campus workspace</Link>
    <CampusContentAdmin />
  </main>;
}
