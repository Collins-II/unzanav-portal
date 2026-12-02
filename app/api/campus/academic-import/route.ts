import mongoose from "mongoose";
import { z } from "zod";
import { AcademicImportError, parseAcademicCsv } from "@/lib/campus/academic-import";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, rateLimit } from "@/lib/server/http";

const input = z.object({
  csv: z.string().min(1).max(128 * 1024),
  source: z.string().trim().min(5).max(200),
  confirmed: z.literal(true),
});

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`academic-import:${staff.id}`, 10, 60_000);
  if (!request.body) throw new HttpError(400, "An import is required.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "", size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 256 * 1024) { await reader.cancel(); throw new HttpError(413, "Import exceeds the size limit."); }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch (error) {
    if (error instanceof TypeError) throw new HttpError(400, "Import must be UTF-8.");
    throw error;
  }
  let raw: unknown;
  try { raw = JSON.parse(text); }
  catch { throw new HttpError(400, "Import must be valid JSON."); }
  const data = input.parse(raw);
  let rows: ReturnType<typeof parseAcademicCsv>;
  try { rows = parseAcademicCsv(data.csv); }
  catch (error) {
    if (error instanceof AcademicImportError) throw new HttpError(400, error.message);
    throw error;
  }
  const records = mongoose.connection.collection<{
    studentId: string; cumulativeAverage: number; verificationDate?: Date;
    verifiedBy?: mongoose.Types.ObjectId; verificationSource?: string; updatedAt?: Date; createdAt?: Date;
  }>("academicrecords");
  await records.createIndex({ studentId: 1 }, { unique: true });
  const now = new Date();
  const adminId = new mongoose.Types.ObjectId(staff.id);
  await mongoose.connection.transaction(async session => {
    const users = await mongoose.connection.collection("users").find({
      studentId: { $in: rows.map(row => row.studentId) }, role: "student", status: "active",
    }, { projection: { studentId: 1 }, session }).toArray();
    const found = new Set(users.map(user => user.studentId));
    if (users.length !== rows.length || rows.some(row => !found.has(row.studentId))) {
      throw new HttpError(400, "Every CSV student ID must identify exactly one active student. No records were imported.");
    }
    await records.bulkWrite(rows.map(row => ({
      updateOne: {
        filter: { studentId: row.studentId },
        update: {
          $set: { cumulativeAverage: row.cumulativeAverage, verificationDate: now, verifiedBy: adminId, verificationSource: data.source, updatedAt: now },
          $setOnInsert: { studentId: row.studentId, createdAt: now },
        },
        upsert: true,
      },
    })), { session });
    await mongoose.connection.collection("academicimportaudits").insertOne({
      actor: adminId, source: data.source, importedAt: now, studentIds: rows.map(row => row.studentId), count: rows.length,
    }, { session });
  });
  return { imported: rows.length };
});
