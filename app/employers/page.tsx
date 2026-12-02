import Link from "next/link";
import { EmployerAdmin } from "@/components/campus/employer-admin";
import { InternshipCompletions } from "@/components/campus/internship-completions";
import { OpportunityReview } from "@/components/campus/opportunity-review";

export default function EmployersPage() {
  return <main className="dealer-main"><Link href="/" className="text-link">Back to campus workspace</Link><OpportunityReview /><EmployerAdmin /><InternshipCompletions /></main>;
}
