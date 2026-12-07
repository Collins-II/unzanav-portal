import Link from "next/link";
import { EmployerAdmin } from "@/components/campus/employer-admin";

export default function EmployersPage() {
  return <main className="dealer-main"><Link href="/" className="text-link">Back to campus workspace</Link><EmployerAdmin /></main>;
}
