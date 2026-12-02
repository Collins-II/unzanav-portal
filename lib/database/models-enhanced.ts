/**
 * Enhanced Models for Corporate Internship Platform
 * Phase 1 & 2 Database Schemas
 * 
 * This file contains all new MongoDB schemas for:
 * - Student Professional Profiles
 * - Connections & Networking
 * - Academic Records & C.A Management
 * - Internship Listings & Applications
 * - Corporate Partner Management
 */

import mongoose, { Schema, type InferSchemaType, type Model } from "mongoose";

function model<S extends Schema<any, any, any, any, any, any, any, any, any>>(
  name: string,
  schema: S
): Model<InferSchemaType<S>> {
  return (
    (mongoose.models[name] as Model<InferSchemaType<S>>) ??
    mongoose.model<InferSchemaType<S>>(name, schema)
  );
}

// ============================================================================
// PHASE 1: Student Professional Profiles
// ============================================================================

const studentProfessionalProfileSchema = new Schema(
  {
    studentId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    academicInfo: {
      cumulativeAverage: {
        type: Number,
        min: 0,
        max: 5,
        default: 0,
      },
      department: String,
      program: String,
      yearOfStudy: { type: Number, min: 1, max: 7 },
      expectedGraduation: Date,
      academicStanding: {
        type: String,
        enum: ["EXCELLENT", "GOOD", "SATISFACTORY", "AT_RISK", "PROBATION"],
        default: "SATISFACTORY",
      },
    },
    professionalProfile: {
      headline: { type: String, maxlength: 100 },
      bio: { type: String, maxlength: 500 },
      profileImage: String,
      bannerImage: String,
      location: String,
      website: String,
      joinedDate: { type: Date, default: Date.now },
      viewCount: { type: Number, default: 0 },
      visibility: {
        type: String,
        enum: ["public", "friends", "private"],
        default: "public",
      },
    },
    skills: [
      {
        _id: false,
        name: String,
        endorsements: { type: Number, default: 0 },
        endorsedBy: [String], // Array of student IDs
        addedDate: Date,
      },
    ],
    experience: [
      {
        _id: true,
        title: String,
        company: String,
        duration: String,
        description: String,
        isInternship: { type: Boolean, default: false },
        startDate: Date,
        endDate: Date,
        highlights: [String],
      },
    ],
    education: [
      {
        _id: true,
        institution: String,
        degree: String,
        fieldOfStudy: String,
        grade: Number,
        activities: String,
        graduationDate: Date,
      },
    ],
    recommendations: [
      {
        _id: true,
        from: {
          studentId: String,
          name: String,
          profileImage: String,
        },
        text: { type: String, maxlength: 1000 },
        date: { type: Date, default: Date.now },
        type: {
          type: String,
          enum: ["recommendation", "endorsement"],
          default: "recommendation",
        },
      },
    ],
    certifications: [
      {
        _id: true,
        name: String,
        issuer: String,
        issueDate: Date,
        credentialUrl: String,
        credentialId: String,
      },
    ],
    portfolio: [
      {
        _id: true,
        title: String,
        description: String,
        link: String,
        image: String,
        tags: [String],
        addedDate: Date,
      },
    ],
    social: {
      _id: false,
      github: String,
      linkedin: String,
      twitter: String,
      portfolio: String,
    },
    statistics: {
      _id: false,
      connectionsCount: { type: Number, default: 0 },
      recommendationsCount: { type: Number, default: 0 },
      endorsementsReceived: { type: Number, default: 0 },
      applicationsSubmitted: { type: Number, default: 0 },
      internshipsCompleted: { type: Number, default: 0 },
      lastProfileUpdate: Date,
    },
  },
  { timestamps: true }
);

studentProfessionalProfileSchema.index({ "academicInfo.department": 1 });
studentProfessionalProfileSchema.index({
  "academicInfo.cumulativeAverage": -1,
});
studentProfessionalProfileSchema.index({ "skills.name": "text" });

// ============================================================================
// Connections System
// ============================================================================

const connectionSchema = new Schema(
  {
    from: { type: String, required: true, index: true },
    to: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "connected", "blocked"],
      default: "pending",
    },
    initiatedAt: { type: Date, default: Date.now },
    connectedAt: Date,
    message: { type: String, maxlength: 500 },
  },
  { timestamps: true }
);

connectionSchema.index({ from: 1, to: 1 }, { unique: true });

// ============================================================================
// Skill Endorsements
// ============================================================================

const endorsementSchema = new Schema(
  {
    skillId: { type: Schema.Types.ObjectId, required: true, index: true },
    from: { type: String, required: true, index: true }, // Student ID
    to: { type: String, required: true, index: true }, // Student ID
    skillName: String,
    date: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

endorsementSchema.index({ from: 1, to: 1, skillName: 1 }, { unique: true });

// ============================================================================
// PHASE 1: Academic Records & C.A Management
// ============================================================================

const academicRecordSchema = new Schema(
  {
    studentId: {
      type: String,
      required: true,
      unique: true,
      index: true,
    },
    cumulativeAverage: {
      type: Number,
      min: 0,
      max: 5,
      required: true,
    },
    courseRecords: [
      {
        _id: true,
        courseCode: String,
        courseName: String,
        credits: Number,
        grade: String,
        marks: Number,
        semester: String,
        year: String,
        completionDate: Date,
      },
    ],
    gpa: { type: Number, min: 0, max: 5 }, // Current semester GPA
    academicStanding: {
      type: String,
      enum: ["EXCELLENT", "GOOD", "SATISFACTORY", "AT_RISK", "PROBATION"],
    },
    warnings: [
      {
        _id: true,
        type: {
          type: String,
          enum: ["low_gpa", "probation", "suspension"],
        },
        issuedAt: Date,
        message: String,
        resolved: { type: Boolean, default: false },
      },
    ],
    achievements: [
      {
        _id: true,
        name: String,
        description: String,
        dateAchieved: Date,
        type: {
          type: String,
          enum: ["dean_list", "scholarship", "award", "honor"],
        },
        issuer: String,
      },
    ],
    progressMetrics: {
      _id: false,
      creditsCompleted: Number,
      creditsRemaining: Number,
      completionPercentage: { type: Number, min: 0, max: 100 },
      estimatedGraduationDate: Date,
    },
    isPublic: {
      type: Boolean,
      default: false,
    },
    lastUpdated: Date,
    verificationDate: Date,
  },
  { timestamps: true }
);

academicRecordSchema.index({ cumulativeAverage: -1 });
academicRecordSchema.index({ academicStanding: 1 });

// ============================================================================
// PHASE 2: Internship Listings & Management
// ============================================================================

const internshipListingSchema = new Schema(
  {
    company: {
      _id: false,
      id: { type: String, required: true, index: true },
      name: { type: String, required: true },
      logo: String,
      description: String,
      location: String,
      website: String,
      industry: String,
    },
    position: {
      _id: false,
      title: { type: String, required: true },
      description: { type: String, required: true },
      responsibilities: [String],
      requirements: [String],
      benefits: [String],
      skillsRequired: [String],
      preferredSkills: [String],
      minimumCumulativeAverage: Number,
    },
    details: {
      _id: false,
      duration: {
        _id: false,
        startDate: Date,
        endDate: Date,
        durationMonths: Number,
      },
      type: {
        type: String,
        enum: ["fullTime", "partTime", "flexible"],
      },
      location: {
        type: String,
        enum: ["onSite", "remote", "hybrid"],
      },
      compensation: {
        _id: false,
        stipend: Number,
        currency: { type: String, default: "ZMW" },
        isSalaried: Boolean,
      },
      department: String,
      yearsExperience: Number,
    },
    posting: {
      _id: false,
      postedAt: { type: Date, default: Date.now },
      deadline: { type: Date, required: true },
      totalPositions: { type: Number, default: 1 },
      filledPositions: { type: Number, default: 0 },
      applicationCount: { type: Number, default: 0 },
      status: {
        type: String,
        enum: ["open", "closing_soon", "closed", "filled"],
        default: "open",
        index: true,
      },
    },
    tags: [String],
    highlights: [String],
    postedBy: { type: String, required: true, index: true }, // Company/HR ID
    published: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

internshipListingSchema.index({ "posting.status": 1 });
internshipListingSchema.index({ "posting.deadline": 1 });
internshipListingSchema.index({ "position.skillsRequired": 1 });
internshipListingSchema.index({ tags: 1 });

// ============================================================================
// Internship Applications
// ============================================================================

const internshipApplicationSchema = new Schema(
  {
    listingId: {
      type: Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: "InternshipListing",
    },
    studentId: {
      type: String,
      required: true,
      index: true,
    },
    applicationDate: {
      type: Date,
      default: Date.now,
      index: true,
    },
    status: {
      type: String,
      enum: [
        "submitted",
        "reviewing",
        "shortlisted",
        "interviewing",
        "offered",
        "rejected",
        "withdrawn",
      ],
      default: "submitted",
      index: true,
    },
    resume: String, // URL to uploaded resume
    coverLetter: { type: String, maxlength: 2000 },
    customAnswers: [
      {
        _id: false,
        question: String,
        answer: String,
      },
    ],
    feedback: String,
    rating: { type: Number, min: 1, max: 5 }, // Company rating
    stages: [
      {
        _id: true,
        name: String, // "Phone Screen", "Technical", "Final"
        status: {
          type: String,
          enum: ["pending", "passed", "failed", "scheduled"],
        },
        scheduledAt: Date,
        result: String,
        notes: String,
      },
    ],
    offer: {
      _id: false,
      status: { type: String, enum: ["pending", "accepted", "rejected"] },
      stipend: Number,
      startDate: Date,
      endDate: Date,
      offerLetter: String, // URL
      issuedAt: Date,
    },
    withdrawalReason: String,
  },
  { timestamps: true }
);

internshipApplicationSchema.index({ listingId: 1, studentId: 1 });
internshipApplicationSchema.index({ status: 1 });

// ============================================================================
// PHASE 2: Corporate Partner Management
// ============================================================================

const corporatePartnerSchema = new Schema(
  {
    companyName: { type: String, required: true, unique: true },
    industry: String,
    registrationNumber: { type: String, unique: true, sparse: true },
    companySize: String,
    hrContact: {
      _id: false,
      name: { type: String, required: true },
      email: { type: String, required: true },
      phone: String,
      title: String,
    },
    verificationStatus: {
      type: String,
      enum: ["pending", "verified", "rejected"],
      default: "pending",
      index: true,
    },
    verificationDate: Date,
    profile: {
      _id: false,
      logo: String,
      banner: String,
      description: String,
      website: String,
      location: String,
      linkedin: String,
      rateCompany: { type: Number, min: 1, max: 5 },
      reviewCount: { type: Number, default: 0 },
      studentRating: { type: Number, min: 1, max: 5 }, // Aggregate rating
    },
    campus: {
      _id: false,
      universityId: { type: String, default: "UNZA" },
      partnershipType: {
        type: String,
        enum: ["recruiting", "sponsorship", "collaboration"],
      },
      partnershipStartDate: Date,
      partnershipTier: {
        type: String,
        enum: ["bronze", "silver", "gold", "platinum"],
        default: "bronze",
      },
    },
    recruitment: {
      _id: false,
      internshipPostings: { type: Number, default: 0 },
      activeJobs: { type: Number, default: 0 },
      hiredStudents: { type: Number, default: 0 },
      totalApplications: { type: Number, default: 0 },
    },
    contact: {
      _id: false,
      website: String,
      phone: String,
      email: String,
      address: String,
    },
    isActive: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

corporatePartnerSchema.index({ verificationStatus: 1 });
corporatePartnerSchema.index({ "campus.partnershipTier": 1 });

// ============================================================================
// Company Reviews & Ratings
// ============================================================================

const companyReviewSchema = new Schema(
  {
    companyId: {
      type: Schema.Types.ObjectId,
      required: true,
      index: true,
      ref: "CorporatePartner",
    },
    studentId: { type: String, required: true, index: true },
    rating: { type: Number, required: true, min: 1, max: 5 },
    title: { type: String, maxlength: 100 },
    review: { type: String, maxlength: 1000 },
    aspects: {
      _id: false,
      workCulture: { type: Number, min: 1, max: 5 },
      learning: { type: Number, min: 1, max: 5 },
      compensation: { type: Number, min: 1, max: 5 },
      management: { type: Number, min: 1, max: 5 },
      workLife: { type: Number, min: 1, max: 5 },
    },
    internshipDuration: String,
    recommendToOthers: Boolean,
    helpful: { type: Number, default: 0 }, // Count of helpful votes
    published: { type: Boolean, default: true, index: true },
  },
  { timestamps: true }
);

companyReviewSchema.index({ companyId: 1, studentId: 1 }, { unique: true });

// ============================================================================
// Mentorship Relationships
// ============================================================================

const mentorshipSchema = new Schema(
  {
    mentorId: { type: String, required: true, index: true },
    menteeId: { type: String, required: true, index: true },
    status: {
      type: String,
      enum: ["pending", "active", "completed", "cancelled"],
      default: "pending",
      index: true,
    },
    field: String, // "Software Engineering", "Finance", etc.
    goals: [String],
    startDate: { type: Date, default: Date.now },
    endDate: Date,
    meetingSchedule: String, // "Weekly", "Bi-weekly", etc.
    hoursLogged: { type: Number, default: 0 },
    feedback: {
      _id: false,
      fromMentor: String,
      fromMentee: String,
      mentorRating: Number,
      menteeRating: Number,
    },
    isPublic: { type: Boolean, default: false },
  },
  { timestamps: true }
);

mentorshipSchema.index({ mentorId: 1, menteeId: 1 }, { unique: true });
mentorshipSchema.index({ status: 1 });

// ============================================================================
// Student Achievements & Badges
// ============================================================================

const achievementSchema = new Schema(
  {
    studentId: { type: String, required: true, index: true },
    badgeType: {
      type: String,
      enum: [
        "profile_complete",
        "first_connection",
        "first_recommendation",
        "five_applications",
        "first_hire",
        "mentor",
        "leaderboard",
        "skill_endorser",
      ],
      required: true,
    },
    title: String,
    description: String,
    icon: String, // URL or emoji
    awardedAt: { type: Date, default: Date.now },
    points: { type: Number, default: 0 },
    visible: { type: Boolean, default: true },
  },
  { timestamps: true }
);

achievementSchema.index({ studentId: 1, badgeType: 1 }, { unique: true });
achievementSchema.index({ awardedAt: -1 });

// ============================================================================
// Export Models
// ============================================================================

export type StudentProfessionalProfileDoc = InferSchemaType<
  typeof studentProfessionalProfileSchema
>;
export type ConnectionDoc = InferSchemaType<typeof connectionSchema>;
export type EndorsementDoc = InferSchemaType<typeof endorsementSchema>;
export type AcademicRecordDoc = InferSchemaType<typeof academicRecordSchema>;
export type InternshipListingDoc = InferSchemaType<
  typeof internshipListingSchema
>;
export type InternshipApplicationDoc = InferSchemaType<
  typeof internshipApplicationSchema
>;
export type CorporatePartnerDoc = InferSchemaType<
  typeof corporatePartnerSchema
>;
export type CompanyReviewDoc = InferSchemaType<typeof companyReviewSchema>;
export type MentorshipDoc = InferSchemaType<typeof mentorshipSchema>;
export type AchievementDoc = InferSchemaType<typeof achievementSchema>;

export const StudentProfessionalProfile = model(
  "StudentProfessionalProfile",
  studentProfessionalProfileSchema
);
export const Connection = model("Connection", connectionSchema);
export const Endorsement = model("Endorsement", endorsementSchema);
export const AcademicRecord = model("AcademicRecord", academicRecordSchema);
export const InternshipListing = model(
  "InternshipListing",
  internshipListingSchema
);
export const InternshipApplication = model(
  "InternshipApplication",
  internshipApplicationSchema
);
export const CorporatePartner = model(
  "CorporatePartner",
  corporatePartnerSchema
);
export const CompanyReview = model("CompanyReview", companyReviewSchema);
export const Mentorship = model("Mentorship", mentorshipSchema);
export const Achievement = model("Achievement", achievementSchema);
