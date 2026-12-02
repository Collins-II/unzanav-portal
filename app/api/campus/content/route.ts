import mongoose from "mongoose";
import { z } from "zod";
import { contentSchema, type ContentInput } from "@/lib/campus/content";
import { Company } from "@/lib/campus/employers";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";

type StoredContent = {
  kind: ContentInput["kind"];
  title: string;
  description: string;
  status: "draft" | "published" | "archived";
  company?: mongoose.Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: mongoose.Types.ObjectId;
  updatedBy: mongoose.Types.ObjectId;
  revision: number;
};
const kinds = z.enum(["graduate", "bursary", "resource", "sponsorship"]);
const objectId = z.string().regex(/^[a-f\d]{24}$/i);

async function prepare(input: ContentInput) {
  if (input.kind === "sponsorship") {
    if (!await Company.exists({ _id: input.company, ...(input.status === "published" ? { verified: true } : {}) })) {
      throw new HttpError(400, input.status === "published" ? "Select an approved company." : "Select an existing company.");
    }
    return { ...input, company: new mongoose.Types.ObjectId(input.company), startsAt: new Date(input.startsAt), endsAt: new Date(input.endsAt) };
  }
  if (input.kind === "graduate" || input.kind === "bursary") return { ...input, deadline: new Date(input.deadline) };
  return { ...input, courseCode: input.courseCode.toUpperCase() };
}

export const GET = handler(async (request: Request) => {
  await requireStaff("admin");
  const params = new URL(request.url).searchParams;
  const kind = kinds.parse(params.get("kind"));
  const page = z.coerce.number().int().min(1).max(10000).parse(params.get("page") ?? "1");
  const rows = await mongoose.connection.collection<StoredContent>("campuscontent")
    .find({ kind }).sort({ createdAt: -1, _id: -1 }).skip((page - 1) * 25).limit(26).toArray();
  const companies = kind === "sponsorship" ? await Company.find().select("name verified").sort({ name: 1 }).lean() : [];
  return { rows: rows.slice(0, 25), hasMore: rows.length > 25, companies };
});

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  const input = contentSchema.parse(await readJson(request));
  const data = await prepare(input);
  const now = new Date();
  const actor = new mongoose.Types.ObjectId(staff.id);
  const result = await mongoose.connection.collection<StoredContent>("campuscontent").insertOne({
    ...data, createdAt: now, updatedAt: now, createdBy: actor, updatedBy: actor, revision: 1,
  });
  return { id: String(result.insertedId) };
});

export const PATCH = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  const body = z.object({ id: objectId, revision: z.number().int().min(1), content: contentSchema }).parse(await readJson(request));
  const data = await prepare(body.content);
  const result = await mongoose.connection.collection<StoredContent>("campuscontent").updateOne(
    { _id: new mongoose.Types.ObjectId(body.id), kind: body.content.kind, revision: body.revision },
    { $set: { ...data, updatedAt: new Date(), updatedBy: new mongoose.Types.ObjectId(staff.id) }, $inc: { revision: 1 } },
  );
  if (!result.matchedCount) throw new HttpError(409, "This item changed. Reload and review it before saving.");
  return { updated: true };
});
