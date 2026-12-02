export class AcademicImportError extends Error {}

export function parseAcademicCsv(csv: string) {
  const lines = csv.replace(/^\uFEFF/, "").split(/\r\n|\n|\r/);
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  if (lines.length < 2 || lines.length > 501) throw new AcademicImportError("Provide a header and 1 to 500 records.");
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
      else if (closed) throw new AcademicImportError("Unexpected characters after a quoted field.");
      else if (char === '"') throw new AcademicImportError("Invalid CSV quoting.");
      else value += char;
    }
    if (quoted) throw new AcademicImportError("Quoted fields cannot span lines.");
    fields.push(value.trim());
    return fields;
  };
  const header = parseLine(lines[0]);
  if (header.length !== 2 || header[0] !== "studentId" || header[1] !== "cumulativeAverage") {
    throw new AcademicImportError("CSV header must be studentId,cumulativeAverage.");
  }
  const ids = new Set<string>();
  return lines.slice(1).map((line, index) => {
    const fields = parseLine(line);
    const [studentId, averageText] = fields;
    if (fields.length !== 2 || !studentId || studentId.length > 100 || !/^(?:\d+(?:\.\d+)?|\.\d+)$/.test(averageText ?? "")) {
      throw new AcademicImportError(`Invalid record on line ${index + 2}.`);
    }
    const cumulativeAverage = Number(averageText);
    if (!Number.isFinite(cumulativeAverage) || cumulativeAverage < 0 || cumulativeAverage > 5) {
      throw new AcademicImportError(`C.A must be between 0 and 5 on line ${index + 2}.`);
    }
    if (ids.has(studentId)) throw new AcademicImportError(`Duplicate student ID on line ${index + 2}.`);
    ids.add(studentId);
    return { studentId, cumulativeAverage };
  });
}
