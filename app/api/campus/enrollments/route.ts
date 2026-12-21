import { z } from "zod";
import { Course, Enrollment, Student, Timetable } from "@/lib/campus/models";
import { Assessment } from "@/lib/campus/assessment-models";
import { objectId } from "@/lib/campus/policy";
import { roomTransaction } from "@/lib/campus/service";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, rateLimit, readJson } from "@/lib/server/http";

const identifier = z.string().trim().min(1).max(100).transform((value) => value.toUpperCase());
const term = z.string().trim().min(1).max(30);
const inputSchema = z.object({
  academicYear: term, semester: term,
  rows: z.array(z.object({ studentId: identifier, courseCode: identifier, carryOver: z.boolean() }).strict()).min(1).max(500),
}).strict();

export const GET = handler(async () => {
  await requireStaff("admin");
  const enrollments = await Enrollment.find().populate("student", "studentId name").populate("course", "code title")
    .sort({ createdAt: -1, _id: -1 }).limit(50).lean();
  return { enrollments };
});

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`enrollments:${staff.id}`, 20, 60000);
  const input = inputSchema.parse(await readJson(request));
  const keys = input.rows.map((row) => JSON.stringify([row.studentId, row.courseCode]));
  if (new Set(keys).size !== keys.length) throw new HttpError(422, "Duplicate student/course enrollment in this request.");
  return roomTransaction([], async (session) => {
    const students = await Student.find({ role: "student", status: "active", studentId: { $in: input.rows.map((row) => row.studentId) } }).session(session).lean();
    const courses = await Course.find({ code: { $in: input.rows.map((row) => row.courseCode) } }).session(session).lean();
    const records = input.rows.map((row) => {
      const student = students.find((item) => item.studentId === row.studentId);
      const course = courses.find((item) => item.code === row.courseCode);
      if (!student || !course) throw new HttpError(422, `Unknown active student or course: ${row.studentId}, ${row.courseCode}.`);
      const selected = new Set([student.mainCourse, ...(student.electiveCourses ?? [])].filter(Boolean).map(String));
      if (!row.carryOver && !selected.has(String(course._id))) {
        throw new HttpError(422, `${row.studentId} has not selected ${row.courseCode}. Update the student's main or elective courses first.`);
      }
      return { student: student._id, course: course._id, academicYear: input.academicYear, semester: input.semester, carryOver: row.carryOver };
    });
    const courseIds = [...new Set(records.map((row) => String(row.course)))];
    if (await Timetable.exists({ course: { $in: courseIds }, academicYear: input.academicYear, semester: input.semester }).session(session)) {
      throw new HttpError(409, "Remove this term's course allocations before changing enrollments, then regenerate sections.");
    }
    if (await Assessment.exists({ audience: "enrolled", status: "published", course: { $in: courseIds }, academicYear: input.academicYear, semester: input.semester }).session(session)) {
      throw new HttpError(409, "Unpublish this term's enrollment-based assessments before changing enrollments.");
    }
    await Enrollment.insertMany(records, { session, ordered: true });
    return { created: records.length };
  });
});

export const DELETE = handler(async (request: Request) => {
  await requireStaff("admin");
  const { id } = z.object({ id: objectId }).strict().parse(await readJson(request));
  return roomTransaction([], async (session) => {
    const row = await Enrollment.findById(id).session(session);
    if (!row) throw new HttpError(404, "Enrollment not found.");
    const student = await Student.findById(row.student).session(session).select("mainCourse electiveCourses").lean();
    const selected = new Set([student?.mainCourse, ...(student?.electiveCourses ?? [])].filter(Boolean).map(String));
    if (!row.carryOver && selected.has(String(row.course))) {
      throw new HttpError(409, "Remove this course from the student's main or elective selection before deleting its current enrollment.");
    }
    if (await Timetable.exists({ course: row.course, academicYear: row.academicYear, semester: row.semester }).session(session)) {
      throw new HttpError(409, "Remove this term's course allocations before changing enrollments, then regenerate sections.");
    }
    if (await Assessment.exists({ audience: "enrolled", status: "published", course: row.course, academicYear: row.academicYear, semester: row.semester }).session(session)) {
      throw new HttpError(409, "Unpublish this term's enrollment-based assessments before changing enrollments.");
    }
    await row.deleteOne({ session });
    return { deleted: true };
  });
});
