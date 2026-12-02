import Link from "next/link";
import { AcademicImport } from "@/components/campus/academic-import";
import { GradeImport } from "@/components/campus/grade-import";

export default function AcademicRecordsPage() {
  return <main className="dealer-main"><Link href="/" className="text-link">Back to campus workspace</Link><GradeImport /><AcademicImport /></main>;
}
