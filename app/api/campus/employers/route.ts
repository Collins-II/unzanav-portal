import { z } from "zod";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";
import { Company } from "@/lib/campus/employers";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const GET = handler(async () => {
  await requireStaff("admin");
  const companies = await Company.find().select("name email industry location verified").sort({ name: 1 }).lean();
  return { companies };
});

export const POST = handler(async (request: Request) => {
  await requireStaff("admin");
  const body = await readJson(request);
  const type = z.object({ type: z.enum(["company", "employer"]) }).parse(body).type;
  if (type === "company") {
    const data = z.object({
      name: z.string().trim().min(1).max(160), email,
      industry: z.string().trim().min(1).max(120), location: z.string().trim().min(1).max(160),
    }).parse(body);
    const company = await Company.create({ ...data, verified: true });
    return { company: { id: String(company._id) } };
  }
  throw new HttpError(410, "Employer accounts are managed on InternBridge.");
});

export const PATCH = handler(async (request: Request) => {
  await requireStaff("admin");
  const body = await readJson(request);
  if (body && typeof body === "object" && body.type === "company") {
    const data = z.object({ id, verified: z.boolean() }).parse(body);
    const result = await Company.updateOne({ _id: data.id }, { $set: { verified: data.verified } });
    if (!result.matchedCount) throw new HttpError(404, "Company not found.");
    return { updated: true };
  }
  throw new HttpError(410, "Employer accounts are managed on InternBridge.");
});
