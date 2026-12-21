import { AuditModel } from "@/lib/database/models";
import type { AuditEntry } from "@/lib/domain";
import { requireStaff } from "@/lib/server/auth";
import { handler } from "@/lib/server/http";

const CAMPUS_AUDIT_ACTIONS = [
  "staff.create",
  "staff.update",
  "staff.password-reset",
  "account.password",
  "lecturer-message.create",
  "lecturer-message.reply",
  "lecturer-message.status",
];

export const GET = handler(async (request: Request): Promise<AuditEntry[]> => {
  await requireStaff("admin");
  const campusScope = new URL(request.url).searchParams.get("scope") === "campus";
  const entries = await AuditModel.find(campusScope ? { action: { $in: CAMPUS_AUDIT_ACTIONS } } : {})
    .sort({ createdAt: -1 }).limit(100).lean();
  return entries.map((entry) => ({ id: entry._id.toString(), actor: entry.actor ?? "System", action: entry.action, summary: entry.summary ?? "", createdAt: new Date(entry.createdAt).toISOString() }));
});
