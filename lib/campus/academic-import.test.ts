import assert from "node:assert/strict";
import { test } from "node:test";
import { parseAcademicCsv } from "./academic-import.ts";

test("academic CSV accepts quoted values, BOM and valid boundary averages", () => {
  assert.deepEqual(parseAcademicCsv('\uFEFFstudentId,cumulativeAverage\r\n"STU1",0\r\nSTU2,5\r\n'), [
    { studentId: "STU1", cumulativeAverage: 0 }, { studentId: "STU2", cumulativeAverage: 5 },
  ]);
});

test("academic CSV rejects duplicate IDs, malformed rows and invalid averages", () => {
  for (const csv of [
    "studentId,cumulativeAverage\nA,1\nA,2",
    "studentId,cumulativeAverage\nA,5.1",
    "studentId,cumulativeAverage\nA,",
    'studentId,cumulativeAverage\n"A,1',
    "other,cumulativeAverage\nA,3",
    "studentId,cumulativeAverage\nA,3,extra",
  ]) assert.throws(() => parseAcademicCsv(csv));
  assert.throws(() => parseAcademicCsv("studentId,cumulativeAverage\n" + Array.from({ length: 501 }, (_, i) => `A${i},1`).join("\n")));
});
