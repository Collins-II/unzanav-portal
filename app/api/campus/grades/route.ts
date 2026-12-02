import mongoose from "mongoose";
import { z } from "zod";
import { GradeImportError, parseGradeCsv, type GradeRow } from "@/lib/campus/grade-import";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, rateLimit } from "@/lib/server/http";

type GradeBatch = {
  rows: GradeRow[];
  source: string;
  status: "draft" | "released" | "discarded";
  createdBy: mongoose.Types.ObjectId;
  createdAt: Date;
  releasedBy?: mongoose.Types.ObjectId;
  releasedAt?: Date;
  discardedBy?: mongoose.Types.ObjectId;
  discardedAt?: Date;
};

async function validateStudents(rows: GradeRow[], session?: mongoose.ClientSession) {
  const ids = [...new Set(rows.map(row => row.studentId))];
  const users = await mongoose.connection.collection("users").find(
    { studentId: { $in: ids }, role: "student", status: "active" },
    { projection: { studentId: 1 }, session },
  ).toArray();
  if (users.length !== ids.length || new Set(users.map(user => user.studentId)).size !== ids.length) {
    throw new HttpError(400, "Every student ID must identify exactly one active student. No results were changed.");
  }
}

export const GET = handler(async () => {
  await requireStaff("admin");
  const batches = await mongoose.connection.collection<GradeBatch>("gradebatches")
    .find({}).sort({ createdAt: -1, _id: -1 }).limit(20).toArray();
  return { batches };
});

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`grade-import:${staff.id}`, 10, 60_000);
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
  let body: unknown;
  try { body = JSON.parse(text); } catch { throw new HttpError(400, "Import must be valid JSON."); }
  const input = z.object({ csv: z.string().min(1).max(128 * 1024), source: z.string().trim().min(5).max(200) }).parse(body);
  let rows: GradeRow[];
  try { rows = parseGradeCsv(input.csv); }
  catch (error) {
    if (error instanceof GradeImportError) throw new HttpError(400, error.message);
    throw error;
  }
  await validateStudents(rows);
  const result = await mongoose.connection.collection<GradeBatch>("gradebatches").insertOne({
    rows, source: input.source, status: "draft", createdBy: new mongoose.Types.ObjectId(staff.id), createdAt: new Date(),
  });
  return { id: String(result.insertedId), count: rows.length };
});

export const PATCH = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`grade-release:${staff.id}`, 20, 60_000);
  let body: unknown;
  try { body = await request.json(); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
  const input = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i), confirmed: z.literal(true) }).parse(body);
  const batches = mongoose.connection.collection<GradeBatch>("gradebatches");
  const batchId = new mongoose.Types.ObjectId(input.id);
  await mongoose.connection.transaction(async session => {
    const batch = await batches.findOne({ _id: batchId, status: "draft" }, { session });
    if (!batch) throw new HttpError(409, "Draft not found or already released.");
    await validateStudents(batch.rows, session);
    const result = await batches.updateOne(
      { _id: batchId, status: "draft" },
      { $set: { status: "released", releasedAt: new Date(), releasedBy: new mongoose.Types.ObjectId(staff.id) } },
      { session },
    );
    if (!result.modifiedCount) throw new HttpError(409, "Draft not found or already released.");
  });
  return { released: true };
});

export const DELETE = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  let body: unknown;
  try { body = await request.json(); } catch { throw new HttpError(400, "Request body must be valid JSON."); }
  const input = z.object({ id: z.string().regex(/^[a-f\d]{24}$/i), confirmed: z.literal(true) }).parse(body);
  const result = await mongoose.connection.collection<GradeBatch>("gradebatches").updateOne(
    { _id: new mongoose.Types.ObjectId(input.id), status: "draft" },
    { $set: { status: "discarded", discardedAt: new Date(), discardedBy: new mongoose.Types.ObjectId(staff.id) } },
  );
  if (!result.modifiedCount) throw new HttpError(409, "Draft not found or no longer editable.");
  return { discarded: true };
});
