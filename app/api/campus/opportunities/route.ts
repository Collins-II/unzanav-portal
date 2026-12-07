import mongoose from "mongoose";
import { z } from "zod";
import { Company } from "@/lib/campus/employers";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError } from "@/lib/server/http";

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

export const PATCH = handler(async () => {
  await requireStaff("admin");
  throw new HttpError(410, "Opportunities are managed on InternBridge.");
});
