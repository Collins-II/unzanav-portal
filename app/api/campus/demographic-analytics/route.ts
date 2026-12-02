import mongoose, { Schema } from "mongoose";
import { requireStaff } from "@/lib/server/auth";
import { handler } from "@/lib/server/http";

const schema = new Schema({
  ageBand: { type: String, required: true },
  expiresAt: { type: Date, required: true },
}, { collection: "demographicconsents" });
const Consent = mongoose.models.CampusDemographicConsent || mongoose.model("CampusDemographicConsent", schema);

export const dynamic = "force-dynamic";
export const GET = handler(async () => {
  await requireStaff("admin");
  const groups = await Consent.aggregate<{ _id: string; count: number }>([
    { $match: { expiresAt: { $gt: new Date() }, ageBand: { $in: ["under-18", "18-24", "25-34", "35+"] } } },
    { $lookup: { from: "users", localField: "user", foreignField: "_id", as: "account" } },
    { $match: { account: { $elemMatch: { role: "student", status: "active" } } } },
    { $group: { _id: "$ageBand", count: { $sum: 1 } } },
    { $match: { count: { $gte: 10 } } },
    { $sort: { _id: 1 } },
  ]);
  return { groups: groups.map(group => ({ ageBand: group._id, countRange: `${Math.floor(group.count / 10) * 10}-${Math.floor(group.count / 10) * 10 + 9}` })) };
});
