import { z } from "zod";
import { requireStaff, hashPassword } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";
import { Company, Employer } from "@/lib/campus/employers";

const id = z.string().regex(/^[a-f\d]{24}$/i);
const email = z.string().trim().toLowerCase().max(254).pipe(z.email());
const password = z.string().min(12).refine(value => Buffer.byteLength(value, "utf8") <= 72, "Password must be at most 72 bytes.");

export const GET = handler(async () => {
  await requireStaff("admin");
  const [companies, employers] = await Promise.all([
    Company.find().select("name email industry location verified").sort({ name: 1 }).lean(),
    Employer.find().select("name email company active").populate("company", "name verified").sort({ name: 1 }).lean(),
  ]);
  return { companies, employers };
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
  const data = z.object({
    name: z.string().trim().min(1).max(160), email, password, company: id,
  }).parse(body);
  if (!await Company.exists({ _id: data.company, verified: true })) {
    throw new HttpError(422, "Select an approved company.");
  }
  const employer = await Employer.create({
    name: data.name, email: data.email, passwordHash: await hashPassword(data.password),
    company: data.company, active: true,
  });
  return { employer: { id: String(employer._id) } };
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
  const data = z.object({
    id, active: z.boolean(), company: id, password: password.optional(),
  }).parse(body);
  if (!await Company.exists({ _id: data.company, ...(data.active ? { verified: true } : {}) })) {
    throw new HttpError(422, data.active ? "Select an approved company." : "Select an existing company.");
  }
  const update: Record<string, unknown> = { active: data.active, company: data.company };
  if (data.password) {
    update.passwordHash = await hashPassword(data.password);
    update.failedLogins = 0;
    update.lockedUntil = null;
  }
  const result = await Employer.updateOne(
    { _id: data.id }, { $set: update, $inc: { sessionVersion: 1 } }, { runValidators: true }
  );
  if (!result.matchedCount) throw new HttpError(404, "Employer account not found.");
  return { updated: true };
});
