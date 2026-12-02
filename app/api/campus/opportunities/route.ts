import mongoose from "mongoose";
import { z } from "zod";
import { Company } from "@/lib/campus/employers";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";

type Listing = {
  company: mongoose.Types.ObjectId;
  title: string;
  description: string;
  location: string;
  industry: string;
  duration: string;
  remote: boolean;
  blindReview?: boolean;
  requiredSkills?: string[];
  minimumCumulativeAverage?: number | null;
  status: string;
  reviewRevision?: number;
  reviewReason?: string;
  applicationDeadline: Date;
  startDate: Date;
  postedDate: Date;
};

export const GET = handler(async (request: Request) => {
  await requireStaff("admin");
  const page = z.coerce.number().int().min(1).max(10000).parse(new URL(request.url).searchParams.get("page") ?? "1");
  const listings = await mongoose.connection.collection<Listing>("internships")
    .find({}).sort({ postedDate: -1, _id: -1 }).skip((page - 1) * 25).limit(26).toArray();
  const companies = await Company.find({ _id: { $in: listings.map(listing => listing.company) } }).select("name verified").lean();
  const names = new Map(companies.map(company => [String(company._id), { name: company.name, verified: company.verified }]));
  return {
    listings: listings.slice(0, 25).map(listing => ({ ...listing, companyDetails: names.get(String(listing.company)) ?? null })),
    hasMore: listings.length > 25,
  };
});

export const PATCH = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  const input = z.object({
    id: z.string().regex(/^[a-f\d]{24}$/i),
    revision: z.number().int().min(1).nullable(),
    action: z.enum(["approve", "reject", "close"]),
    reason: z.string().trim().max(1000).optional(),
  }).parse(await readJson(request));
  if (input.action === "reject" && !input.reason) throw new HttpError(400, "Provide feedback for the employer.");
  const listings = mongoose.connection.collection<Listing>("internships");
  const id = new mongoose.Types.ObjectId(input.id);
  const status = input.action === "close" ? "active" : "pending_review";
  await mongoose.connection.transaction(async session => {
    const revision = input.revision === null ? { $exists: false } : input.revision;
    const filter = { _id: id, status, reviewRevision: revision };
    const listing = await listings.findOne(filter, { session });
    if (!listing) throw new HttpError(409, "Listing changed or is no longer available for this action. Refresh and review it again.");
    if (input.action === "approve") {
      if (!(listing.applicationDeadline instanceof Date) || !Number.isFinite(listing.applicationDeadline.getTime()) || listing.applicationDeadline <= new Date() ||
          !(listing.startDate instanceof Date) || !Number.isFinite(listing.startDate.getTime()) || listing.startDate < listing.applicationDeadline) {
        throw new HttpError(400, "The listing dates are no longer valid. Ask the employer to update them.");
      }
      const company = await Company.collection.updateOne(
        { _id: listing.company, verified: true },
        { $inc: { opportunityReviewRevision: 1 } },
        { session },
      );
      if (!company.matchedCount) {
        throw new HttpError(400, "The company is no longer approved.");
      }
    }
    const nextStatus = input.action === "approve" ? "active" : input.action === "reject" ? "rejected" : "closed";
    const result = await listings.updateOne(filter, {
      $set: { status: nextStatus, reviewReason: input.action === "reject" ? input.reason : "", updatedAt: new Date() },
      $inc: { reviewRevision: 1 },
    }, { session });
    if (!result.modifiedCount) throw new HttpError(409, "Listing changed. Refresh and review it again.");
    await mongoose.connection.collection("opportunityreviews").insertOne({
      listing: id, company: listing.company, actor: new mongoose.Types.ObjectId(staff.id),
      action: input.action, reason: input.reason || "", reviewedRevision: input.revision, createdAt: new Date(),
    }, { session });
  });
  return { updated: true };
});
