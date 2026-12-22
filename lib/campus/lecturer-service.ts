import type { ClientSession } from "mongoose";
import { Staff } from "@/lib/database/models";
import { Course, Programme } from "@/lib/campus/models";
import { HttpError } from "@/lib/server/http";

export async function validateLecturerAssignments(input: {
  role: string; programmes: string[]; courses: string[]; active?: boolean;
}, session?: ClientSession | null) {
  const uniqueProgrammes = [...new Set(input.programmes)];
  const uniqueCourses = [...new Set(input.courses)];
  if (input.role === "lecturer" && input.active !== false && (!uniqueProgrammes.length || !uniqueCourses.length)) {
    throw new HttpError(422, "Lecturers need at least one programme and one course assignment.");
  }
  if (input.role !== "lecturer") return { programmes: [], courses: [] };
  const programmes = await Programme.find({ _id: { $in: uniqueProgrammes } }).select("courses").session(session ?? null).lean();
  if (programmes.length !== uniqueProgrammes.length) throw new HttpError(422, "Select existing study programmes.");
  const programmeCourses = new Set(programmes.flatMap((programme) => (programme.courses ?? []).map(String)));
  const invalidCourses = uniqueCourses.filter((course) => !programmeCourses.has(course));
  if (invalidCourses.length) throw new HttpError(422, "Every lecturer course must belong to one of the assigned programmes.");
  if (await Course.countDocuments({ _id: { $in: uniqueCourses } }).session(session ?? null) !== uniqueCourses.length) {
    throw new HttpError(422, "Select existing courses.");
  }
  return { programmes: uniqueProgrammes, courses: uniqueCourses };
}

export async function requireEligibleLecturer(lecturerId: string, courseId: string, session?: ClientSession | null) {
  const lecturer = await Staff.findOne({
    _id: lecturerId, role: "lecturer", active: true, courses: courseId,
  }).session(session ?? null).select("name programmes courses");
  if (!lecturer) throw new HttpError(422, "Choose an active lecturer assigned to this course.");
  const programme = await Programme.exists({ _id: { $in: lecturer.programmes }, courses: courseId }).session(session ?? null);
  if (!programme) throw new HttpError(422, "The lecturer's programme assignments do not include this course.");
  return lecturer;
}
