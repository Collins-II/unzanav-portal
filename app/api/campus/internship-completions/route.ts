import mongoose from "mongoose";
import { z } from "zod";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";

const confirmation = z.object({
  applicationId: z.string().regex(/^[a-f\d]{24}$/i),
  confirmed: z.literal(true),
});
const revocation = z.object({
  applicationId: z.string().regex(/^[a-f\d]{24}$/i),
  reason: z.string().trim().min(5).max(500),
  confirmed: z.literal(true),
});

export const GET = handler(async (request: Request) => {
  await requireStaff("admin");
  const params = new URL(request.url).searchParams;
  const page = Number(params.get("page") || 1);
  const state = params.get("state") || "pending";
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new HttpError(400, "Invalid page.");
  if (state !== "pending" && state !== "confirmed") throw new HttpError(400, "Invalid completion state.");
  const applications = mongoose.connection.collection("applications");
  const filter = state === "pending"
    ? { status: { $in: ["offer_accepted", "accepted"] }, completionVerifiedAt: { $exists: false } }
    : { completionVerifiedAt: { $type: "date" } };
  const [rows, total] = await Promise.all([
    applications.aggregate([
      { $match: filter },
      { $sort: { updatedAt: -1, _id: -1 } },
      { $skip: (page - 1) * 50 }, { $limit: 50 },
      { $lookup: { from: "users", localField: "student", foreignField: "_id", as: "studentInfo" } },
      { $lookup: { from: "companies", localField: "company", foreignField: "_id", as: "companyInfo" } },
      { $lookup: { from: "internships", localField: "internship", foreignField: "_id", as: "internshipInfo" } },
      { $project: {
        studentId: { $arrayElemAt: ["$studentInfo.studentId", 0] },
        studentName: { $arrayElemAt: ["$studentInfo.name", 0] },
        companyName: { $arrayElemAt: ["$companyInfo.name", 0] },
        internshipTitle: { $arrayElemAt: ["$internshipInfo.title", 0] },
        status: 1, completionVerifiedAt: 1,
      } },
    ]).toArray(),
    applications.countDocuments(filter),
  ]);
  return { applications: rows, page, total };
});

export const POST = handler(async (request: Request) => {
  const admin = await requireStaff("admin");
  const data = confirmation.parse(await readJson(request));
  const result = await mongoose.connection.collection("applications").updateOne(
    {
      _id: new mongoose.Types.ObjectId(data.applicationId),
      status: { $in: ["offer_accepted", "accepted"] },
      completionVerifiedAt: { $exists: false },
    },
    { $set: { completionVerifiedAt: new Date(), completionVerifiedBy: new mongoose.Types.ObjectId(admin.id) } }
  );
  if (!result.matchedCount) throw new HttpError(409, "Application not found, not eligible, or already confirmed.");
  return { confirmed: true };
});

export const PATCH = handler(async (request: Request) => {
  const admin = await requireStaff("admin");
  const data = revocation.parse(await readJson(request));
  const applications = mongoose.connection.collection<{
    completionVerifiedAt?: Date;
    completionVerifiedBy?: mongoose.Types.ObjectId;
    completionRevocations?: Array<{ verifiedAt: Date; verifiedBy: mongoose.Types.ObjectId; revokedAt: Date; revokedBy: mongoose.Types.ObjectId; reason: string }>;
  }>("applications");
  const result = await applications.updateOne(
    { _id: new mongoose.Types.ObjectId(data.applicationId), completionVerifiedAt: { $type: "date" } },
    [
      { $set: { completionRevocations: { $concatArrays: [
        { $ifNull: ["$completionRevocations", []] },
        [{ verifiedAt: "$completionVerifiedAt", verifiedBy: "$completionVerifiedBy", revokedAt: new Date(), revokedBy: new mongoose.Types.ObjectId(admin.id), reason: { $literal: data.reason } }],
      ] } } },
      { $unset: ["completionVerifiedAt", "completionVerifiedBy"] },
    ]
  );
  if (!result.matchedCount) throw new HttpError(409, "Completion not found or already revoked.");
  return { revoked: true };
});
