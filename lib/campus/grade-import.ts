import { z } from "zod";

export class GradeImportError extends Error {}

const field = (max: number) => z.string().trim().min(1).max(max).refine(value => !/[\u0000-\u001f\u007f]/.test(value));
const gradeRow = z.object({
  studentId: field(100).transform(value => value.toUpperCase()),
  courseCode: field(40).transform(value => value.toUpperCase()),
  courseName: field(160),
  academicYear: field(40),
  semester: field(40).transform(value => value.toUpperCase()),
  grade: field(40),
  mark: z.string().trim().max(40).refine(value => !/[\u0000-\u001f\u007f]/.test(value)),
});

export type GradeRow = z.infer<typeof gradeRow>;

export function parseGradeCsv(csv: string): GradeRow[] {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length < 2 || lines.length > 501) throw new GradeImportError("Provide a header and 1 to 500 results.");
  const parseLine = (line: string) => {
    const fields: string[] = [];
    let value = "", quoted = false, closed = false;
    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (quoted) {
        if (char === '"' && line[i + 1] === '"') { value += '"'; i++; }
        else if (char === '"') { quoted = false; closed = true; }
        else value += char;
      } else if (char === ",") { fields.push(value.trim()); value = ""; closed = false; }
      else if (char === '"' && !value && !closed) quoted = true;
      else if (closed || char === '"') throw new GradeImportError("Invalid CSV quoting.");
      else value += char;
    }
    if (quoted) throw new GradeImportError("Quoted fields cannot span lines.");
    fields.push(value.trim());
    return fields;
  };
  const header = ["studentId", "courseCode", "courseName", "academicYear", "semester", "grade", "mark"];
  const parsedHeader = parseLine(lines[0]);
  if (parsedHeader.length !== header.length || header.some((value, index) => parsedHeader[index] !== value)) {
    throw new GradeImportError(`CSV header must be ${header.join(",")}.`);
  }
  const seen = new Set<string>();
  return lines.slice(1).map((line, index) => {
    const fields = parseLine(line);
    if (fields.length !== header.length) throw new GradeImportError(`Invalid number of fields on line ${index + 2}.`);
    const parsed = gradeRow.safeParse(Object.fromEntries(header.map((key, i) => [key, fields[i]])));
    if (!parsed.success) throw new GradeImportError(`Invalid or missing result on line ${index + 2}.`);
    const row = parsed.data;
    const key = JSON.stringify([row.studentId, row.courseCode, row.academicYear, row.semester]);
    if (seen.has(key)) throw new GradeImportError(`Duplicate course result on line ${index + 2}.`);
    seen.add(key);
    return row;
  });
}
