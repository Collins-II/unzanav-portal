import mongoose, { Schema, type InferSchemaType } from "mongoose";

function register<S extends Schema>(name: string, schema: S, collection: string) {
  return (mongoose.models[name] as mongoose.Model<InferSchemaType<S>>) ||
    mongoose.model<InferSchemaType<S>>(name, schema, collection);
}
const ref = (name: string) => ({ type: Schema.Types.ObjectId, ref: name, required: true });

export const Room = register("CampusRoom", new Schema({
  name: { type: String, required: true }, code: { type: String, required: true, unique: true },
  building: { type: String, required: true }, floor: { type: Number, default: 0 },
  capacity: { type: Number, default: 0 }, category: { type: String, default: "lecture_hall" },
  spaceType: { type: String, required: true }, latitude: Number, longitude: Number,
  location: { type: { type: String, default: "Point" }, coordinates: [Number] },
  equipment: [String], description: String, isAvailable: { type: Boolean, default: true },
  scheduleVersion: { type: Number, default: 0 },
}, { timestamps: true }), "rooms");
export const Department = register("CampusDepartment", new Schema({
  code: { type: String, required: true, unique: true }, name: { type: String, required: true },
}, { timestamps: true }), "departments");
export const Course = register("CampusCourse", new Schema({
  code: { type: String, required: true, unique: true }, title: { type: String, required: true },
  department: ref("CampusDepartment"),
}, { timestamps: true }), "courses");
export const Programme = register("CampusProgramme", new Schema({
  code: { type: String, required: true, unique: true }, name: { type: String, required: true },
  department: ref("CampusDepartment"), campus: { type: String, enum: ["main", "ridgeway"], required: true },
  courses: { type: [{ type: Schema.Types.ObjectId, ref: "CampusCourse" }], default: [] },
}, { timestamps: true }), "programmes");
if (!Programme.schema.path("courses")) Programme.schema.add({
  courses: { type: [{ type: Schema.Types.ObjectId, ref: "CampusCourse" }], default: [] },
});
export const Timetable = register("CampusTimetableEnrolledSections", new Schema({
  academicYear: { type: String, required: true }, semester: { type: String, required: true },
  department: ref("CampusDepartment"), course: ref("CampusCourse"), room: ref("CampusRoom"),
  cohort: String, lecturer: String, dayOfWeek: { type: Number, required: true },
  lecturerId: { type: Schema.Types.ObjectId, ref: "Staff", default: null },
  startTime: { type: String, required: true }, endTime: { type: String, required: true },
  notes: String, status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
  classSize: { type: Number, default: 0 }, requiredEquipment: [String], roomType: String,
  studentIds: { type: [Schema.Types.ObjectId], default: undefined, select: false },
  enrollmentManaged: { type: Boolean, default: false },
  startsOn: String, endsOn: String,
}, { timestamps: true }), "timetableallocations");
const termSchema = new Schema({
  academicYear: { type: String, required: true }, semester: { type: String, required: true },
  startsOn: { type: String, required: true }, endsOn: { type: String, required: true },
}, { timestamps: true });
termSchema.index({ academicYear: 1, semester: 1 }, { unique: true });
export const AcademicTerm = register("CampusAcademicTerm", termSchema, "academicterms");
const enrollmentSchema = new Schema({
  student: ref("CampusStudent"), course: ref("CampusCourse"),
  academicYear: { type: String, required: true }, semester: { type: String, required: true },
  carryOver: { type: Boolean, required: true, default: false },
}, { timestamps: true });
enrollmentSchema.index({ academicYear: 1, semester: 1, course: 1, student: 1 }, { unique: true });
enrollmentSchema.index({ student: 1, academicYear: 1, semester: 1 });
export const Enrollment = register("CampusEnrollment", enrollmentSchema, "courseenrollments");
export const Announcement = register("CampusAnnouncement", new Schema({
  title: { type: String, required: true }, message: { type: String, required: true },
  priority: { type: String, enum: ["normal", "important", "urgent"], default: "normal" },
  status: { type: String, enum: ["draft", "published"], default: "draft", index: true },
}, { timestamps: true }), "announcements");
const studentSchema = new Schema({
  studentId: { type: String, required: true, unique: true }, name: { type: String, required: true },
  email: { type: String, required: true, unique: true }, password: { type: String, required: true, select: false },
  role: { type: String, default: "student" }, department: String, program: String, year: String, phone: String,
  campus: { type: String, enum: ["main", "ridgeway"] },
  mainCourse: { type: Schema.Types.ObjectId, ref: "CampusCourse", default: null },
  electiveCourses: {
    type: [{ type: Schema.Types.ObjectId, ref: "CampusCourse" }], default: [],
    validate: {
      validator(courses: mongoose.Types.ObjectId[]) {
        return new Set(courses.map(String)).size === courses.length && (!courses.length || courses.length >= 4);
      },
      message: "Select at least four distinct elective courses.",
    },
  },
  passwordSetupRequired: { type: Boolean, default: false },
  failedLogins: { type: Number, default: 0, select: false }, lockedUntil: { type: Date, select: false },
  status: { type: String, enum: ["active", "pending", "inactive"], default: "active" },
  loginDisabled: { type: Boolean, default: false },
  alumniVerified: { type: Boolean, default: false },
}, { timestamps: true });
studentSchema.pre("validate", function () {
  const electives = this.electiveCourses.map(String);
  if (!this.mainCourse && electives.length) this.invalidate("mainCourse", "Select a main course before assigning electives.");
  if (this.mainCourse && !electives.length) this.invalidate("electiveCourses", "Select at least four elective courses.");
  if (this.mainCourse && electives.includes(String(this.mainCourse))) this.invalidate("electiveCourses", "The main course cannot also be an elective course.");
});
export const Student = register("CampusStudent", studentSchema, "users");
if (!Student.schema.path("loginDisabled")) Student.schema.add({ loginDisabled: { type: Boolean, default: false } });
if (!Student.schema.path("mainCourse")) Student.schema.add({
  mainCourse: { type: Schema.Types.ObjectId, ref: "CampusCourse", default: null },
});
if (!Student.schema.path("electiveCourses")) Student.schema.add({
  electiveCourses: {
    type: [{ type: Schema.Types.ObjectId, ref: "CampusCourse" }], default: [],
    validate: {
      validator(courses: mongoose.Types.ObjectId[]) {
        return new Set(courses.map(String)).size === courses.length && (!courses.length || courses.length >= 4);
      },
      message: "Select at least four distinct elective courses.",
    },
  },
});
export const Booking = register("CampusBooking", new Schema({
  user: ref("CampusStudent"), room: ref("CampusRoom"), purpose: { type: String, required: true },
  title: String, attendees: { type: Number, default: 1 },
  tutorialGroup: { type: new Schema({ groupName: String, courseCode: String, topic: String, leaderName: String }, { _id: false }) },
  requestedAt: Date, cancellationReason: String,
  conversation: { type: Schema.Types.ObjectId, default: null },
  startTime: { type: Date, required: true }, endTime: { type: Date, required: true },
  status: { type: String, enum: ["pending", "confirmed", "cancelled"], default: "pending" },
}, { timestamps: true }), "bookings");

export const Notification = register("CampusNotification", new Schema({
  user: ref("CampusStudent"),
  type: { type: String, required: true },
  priority: { type: String, enum: ["low", "normal", "high", "urgent"], default: "normal" },
  title: { type: String, required: true, trim: true },
  message: { type: String, required: true, trim: true },
  description: { type: String, trim: true },
  actionUrl: String,
  actionLabel: { type: String, default: "View Details" },
  relatedId: {
    bookingId: { type: Schema.Types.ObjectId, default: null },
    roomId: { type: Schema.Types.ObjectId, default: null },
  },
  isRead: { type: Boolean, default: false },
  readAt: { type: Date, default: null },
  isDeleted: { type: Boolean, default: false },
  deletedAt: { type: Date, default: null },
  expiresAt: { type: Date, required: true },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true }), "notifications");

const lecturerConversationSchema = new Schema({
  lecturer: ref("Staff"),
  subject: { type: String, required: true, trim: true, maxlength: 120 },
  status: { type: String, enum: ["open", "closed"], default: "open", index: true },
  unreadByStaff: { type: Number, default: 0 },
  unreadByLecturer: { type: Number, default: 0 },
  lastMessageAt: { type: Date, default: Date.now, index: true },
  preview: { type: String, default: "" },
}, { timestamps: true });
lecturerConversationSchema.index({ lecturer: 1, lastMessageAt: -1 });
export const LecturerConversation = register("CampusLecturerConversation", lecturerConversationSchema, "campuslecturerconversations");

const lecturerMessageSchema = new Schema({
  conversationId: ref("CampusLecturerConversation"),
  senderId: { type: Schema.Types.ObjectId, ref: "Staff", required: true },
  senderRole: { type: String, enum: ["staff", "lecturer"], required: true },
  authorName: { type: String, required: true, maxlength: 100 },
  body: { type: String, required: true, trim: true, maxlength: 4000 },
}, { timestamps: true });
lecturerMessageSchema.index({ conversationId: 1, createdAt: 1 });
export const LecturerMessage = register("CampusLecturerMessage", lecturerMessageSchema, "campuslecturermessages");

const importBatchSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true },
  resource: { type: String, enum: ["students", "courses"], required: true },
  rows: { type: [Schema.Types.Mixed], required: true },
  updateExisting: { type: Boolean, required: true },
  fingerprint: { type: String, required: true },
  status: { type: String, enum: ["preview", "completed"], default: "preview" },
  result: { created: Number, updated: Number, skipped: Number },
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
importBatchSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const ImportBatch = register("CampusImportBatch", importBatchSchema, "campusimportbatches");

const scheduleBatchSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true },
  fingerprint: { type: String, required: true },
  result: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["preview", "completed"], default: "preview" },
  allocationIds: [Schema.Types.ObjectId],
  expiresAt: { type: Date, required: true },
}, { timestamps: true });
scheduleBatchSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const ScheduleBatch = register("CampusScheduleBatch", scheduleBatchSchema, "campusschedulebatches");
const scheduleJobSchema = new Schema({
  owner: { type: Schema.Types.ObjectId, required: true, index: true },
  input: { type: Schema.Types.Mixed, required: true },
  status: { type: String, enum: ["queued", "running", "completed", "failed"], default: "queued", index: true },
  progress: { type: Number, default: 0 },
  progressMessage: { type: String, default: "" },
  estimatedCompletionAt: Date,
  result: Schema.Types.Mixed,
  error: String,
  startedAt: Date,
  completedAt: Date,
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true });
export const ScheduleJob = register("CampusScheduleJob", scheduleJobSchema, "campusschedulejobs");
