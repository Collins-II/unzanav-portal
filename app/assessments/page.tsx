import { AssessmentPanel } from "@/components/campus/assessment-panel";
import { CampusShell } from "@/components/campus/shell";

export const metadata = { title: "Quizzes & examinations" };
export default function AssessmentsPage() {
  return <CampusShell title="Quizzes & examinations" activeHref="/assessments"><AssessmentPanel /></CampusShell>;
}
