import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

const companySchema = new Schema({
  name: { type: String, required: true, unique: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  industry: { type: String, required: true, trim: true },
  location: { type: String, required: true, trim: true },
  verified: { type: Boolean, default: false },
  internshipsPosted: { type: Number, default: 0 },
  totalApplications: { type: Number, default: 0 },
  averageRating: { type: Number, default: 0 },
  reviewsCount: { type: Number, default: 0 },
  followersCount: { type: Number, default: 0 },
}, { timestamps: true, strict: false });

const employerSchema = new Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, trim: true, lowercase: true },
  passwordHash: { type: String, required: true, select: false },
  company: { type: Schema.Types.ObjectId, ref: "EmployerAdminCompany", required: true },
  active: { type: Boolean, default: true },
  sessionVersion: { type: Number, default: 0 },
  failedLogins: { type: Number, default: 0, select: false },
  lockedUntil: { type: Date, select: false },
}, { timestamps: true });

type CompanyDoc = InferSchemaType<typeof companySchema>;
type EmployerDoc = InferSchemaType<typeof employerSchema>;
export const Company = (mongoose.models.EmployerAdminCompany as Model<CompanyDoc> | undefined) ??
  mongoose.model<CompanyDoc>("EmployerAdminCompany", companySchema, "companies");
export const Employer = (mongoose.models.EmployerAccount as Model<EmployerDoc> | undefined) ??
  mongoose.model<EmployerDoc>("EmployerAccount", employerSchema, "employeraccounts");
