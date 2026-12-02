import assert from "node:assert/strict";
import { test } from "node:test";
import { parseGradeCsv } from "./grade-import.ts";

const header = "studentId,courseCode,courseName,academicYear,semester,grade,mark";

test("parses course results without calculating a grade or average", () => {
  const rows = parseGradeCsv(`${header}\ns1,cs101,"Intro, Computing",2026,semester 1,B+,`);
  assert.deepEqual(rows, [{
    studentId: "S1", courseCode: "CS101", courseName: "Intro, Computing",
    academicYear: "2026", semester: "SEMESTER 1", grade: "B+", mark: "",
  }]);
});

test("rejects malformed, duplicate and oversized imports", () => {
  for (const csv of [
    `"${header}"\nS1,CS1,Intro,2026,1,A,`,
    `${header}\nS1,CS1,Intro,2026,1,A,\ns1,cs1,Intro,2026,1,B,`,
    `${header}\nS1,CS1,"unclosed,2026,1,A,`,
    `${header}\nS1,CS1,Intro,2026,1,,`,
    `${header}\n${Array(501).fill("S1,CS1,Intro,2026,1,A,").join("\n")}`,
  ]) assert.throws(() => parseGradeCsv(csv));
});
