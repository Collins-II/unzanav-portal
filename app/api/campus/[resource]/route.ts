import { type Model } from "mongoose";
import { z } from "zod";
import { requireStaff, hashPassword } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";
import { AcademicTerm, Announcement, Booking, Course, Department, Enrollment, Programme, Room, Student, Timetable } from "@/lib/campus/models";
import { programmeAssignment } from "@/lib/campus/programme-service";
import { lusakaTime, objectId, overlaps, resourceSchemas, studentCourseSelectionError, type Resource } from "@/lib/campus/policy";
import { roomTransaction } from "@/lib/campus/service";
import { scheduleSnapshot } from "@/lib/campus/schedule-service";
import { allocationConflict, occursOnDate } from "@/lib/campus/scheduler";
import { Assessment } from "@/lib/campus/assessment-models";
import { unassignedLecturerPrefix } from "@/lib/campus/school-scheduler";
import { requireEligibleLecturer } from "@/lib/campus/lecturer-service";
import { notifyBookingCancelled } from "@/lib/campus/booking-notifications";

const models = { rooms: Room, departments: Department, courses: Course, programmes: Programme, timetable: Timetable, announcements: Announcement, students: Student };
type Context = { params: Promise<{ resource: string }> };
async function resourceContext(context: Context) {
  const resource = (await context.params).resource as Resource;
  if (!Object.hasOwn(resourceSchemas, resource)) throw new HttpError(404, "Unknown campus resource.");
  await requireStaff(resource === "students" || resource === "programmes" ? "admin" : undefined);
  // The resource key and its validator select the corresponding schema together.
  return { resource, model: models[resource] as unknown as Model<Record<string, unknown>> };
}
async function save(request: Request, context: Context, update: boolean) {
  const { resource, model } = await resourceContext(context);
  const raw = z.record(z.string(), z.unknown()).parse(await readJson(request));
  const { _id, ...body } = raw;
  const id = update ? objectId.parse(_id) : undefined;
  if (update && !await model.exists({ _id: id, ...(resource === "students" ? { role: "student" } : {}) })) throw new HttpError(404, "Record not found.");
  const parsed = resourceSchemas[resource].parse(body);
  const data = { ...parsed } as Record<string, unknown>;
  if (resource === "students") {
    if (!update && !data.password) throw new HttpError(422, "A password of at least 10 characters is required.");
    if (typeof data.password === "string") {
      data.password = await hashPassword(data.password);
      data.passwordSetupRequired = false;
      data.failedLogins = 0;
      data.lockedUntil = null;
    }
    else delete data.password;
    data.role = "student";
    return roomTransaction([], async (session) => {
      const student = id ? await Student.findById(id).session(session) : null;
      const selectionTouched = Object.hasOwn(body, "mainCourse") || Object.hasOwn(body, "electiveCourses");
      if (id && !Object.hasOwn(body, "program")) {
        delete data.program;
        delete data.department;
      }
      if (id && !selectionTouched) {
        delete data.mainCourse;
        delete data.electiveCourses;
      } else if (student && !Object.hasOwn(body, "mainCourse")) {
        data.mainCourse = student.mainCourse ? String(student.mainCourse) : null;
      } else if (student && !Object.hasOwn(body, "electiveCourses")) {
        data.electiveCourses = student.electiveCourses?.map(String) ?? [];
      }
      if (student?.passwordSetupRequired && data.status === "active" && !data.password) throw new HttpError(422, "Set a password before activating this imported student account.");
      if (student?.loginDisabled && data.loginDisabled === false && !data.password) throw new HttpError(422, "Set a new password before enabling student sign-in.");
      if (!id || Object.hasOwn(body, "program")) {
        if (typeof data.program === "string" && data.program) {
          if (!student || student.program !== data.program || await Programme.exists({ code: data.program.toUpperCase() }).session(session)) Object.assign(data, await programmeAssignment(data.program, session));
          else if (!Object.hasOwn(body, "department")) data.department = student.department ?? "";
        } else { data.campus = null; data.department = ""; }
      }
      const selectionError = selectionTouched ? studentCourseSelectionError(data.mainCourse as string | null, data.electiveCourses as string[]) : null;
      if (selectionError) throw new HttpError(422, selectionError);
      if (selectionTouched && (data.mainCourse || (data.electiveCourses as string[]).length)) {
        const programme = typeof data.program === "string"
          ? await Programme.findOne({ code: data.program.toUpperCase() }).session(session).select("courses").lean()
          : null;
        if (!programme) throw new HttpError(422, "Select a study programme before assigning courses.");
        const allowed = new Set((programme.courses ?? []).map(String));
        const selected = [data.mainCourse, ...(data.electiveCourses as string[])].map(String);
        if (selected.some((course) => !allowed.has(course))) {
          throw new HttpError(422, "The main and elective courses must belong to the selected study programme.");
        }
      }
      const record = id ? await Student.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true, session }) : (await Student.create([data], { session }))[0];
      if (!record) throw new HttpError(404, "Student not found.");
      const today = new Date().toISOString().slice(0, 10);
      const term = selectionTouched
        ? await AcademicTerm.findOne({ endsOn: { $gte: today } }).sort({ startsOn: 1 }).session(session).lean()
          ?? await AcademicTerm.findOne().sort({ startsOn: -1 }).session(session).lean()
        : null;
      if (selectionTouched && term) {
        const selected = [...new Set([record.mainCourse, ...record.electiveCourses].filter(Boolean).map(String))];
        const existing = await Enrollment.find({
          student: record._id, academicYear: term.academicYear, semester: term.semester,
        }).session(session).select("course carryOver").lean();
        const enrolled = new Set(existing.map((row) => String(row.course)));
        const additions = selected.filter((course) => !enrolled.has(course));
        const removals = existing.filter((row) => !row.carryOver && !selected.includes(String(row.course)));
        const removalIds = removals.map((row) => row._id);
        const affected = [...new Set([...additions, ...removals.map((row) => String(row.course))])];
        if (affected.length && await Timetable.exists({
          course: { $in: affected }, academicYear: term.academicYear, semester: term.semester,
        }).session(session)) throw new HttpError(409, "Remove this term's affected course allocations before changing course selections, then regenerate sections.");
        if (affected.length && await Assessment.exists({
          audience: "enrolled", status: "published", course: { $in: affected },
          academicYear: term.academicYear, semester: term.semester,
        }).session(session)) throw new HttpError(409, "Unpublish this term's affected enrollment-based assessments before changing course selections.");
        if (removalIds.length) await Enrollment.deleteMany({ _id: { $in: removalIds } }, { session });
        if (additions.length) await Enrollment.insertMany(additions.map((course) => ({
          student: record._id, course, academicYear: term.academicYear, semester: term.semester, carryOver: false,
        })), { session });
      }
      return { record: { _id: record._id } };
    });
  }
  if (resource === "rooms") {
    data.location = { type: "Point", coordinates: [data.longitude, data.latitude] };
    data.category = data.spaceType === "lecture_room" ? "lecture_hall" : data.spaceType;
    if (id) return roomTransaction([id], async (session) => {
      if (await Assessment.exists({ room: id, status: "published", endTime: { $gt: new Date() } }).session(session)) throw new HttpError(409, "Unpublish upcoming assessments before changing their room.");
      if (await Booking.exists({ room: id, status: { $in: ["pending", "confirmed"] }, endTime: { $gt: new Date() }, attendees: { $gt: data.capacity } }).session(session)) {
        throw new HttpError(409, "Capacity cannot be reduced below an upcoming booking's attendance.");
      }
      if (data.spaceType !== "lecture_room" && await Booking.exists({ room: id, status: { $in: ["pending", "confirmed"] }, endTime: { $gt: new Date() } }).session(session)) {
        throw new HttpError(409, "Cancel upcoming bookings before changing this lecture room's space type.");
      }
      if (data.isAvailable === false && (await Booking.exists({ room: id, status: { $in: ["pending", "confirmed"] }, endTime: { $gt: new Date() } }).session(session) ||
        await Timetable.exists({ room: id, status: "published" }).session(session))) {
        throw new HttpError(409, "Cancel bookings and unpublish this room's timetable before marking it unavailable.");
      }
      const record = await model.findByIdAndUpdate(id, { $set: data }, { session, new: true, runValidators: true });
      const snapshot = await scheduleSnapshot(session);
      const published = await Timetable.find({ status: "published" }).session(session).lean();
      for (const row of snapshot.allocations.filter((allocation) => allocation.room === id && (allocation.id?.startsWith("assessment:") || published.some((item) => String(item._id) === allocation.id)))) {
        const conflict = allocationConflict(row, snapshot.allocations.filter((allocation) => allocation.id?.startsWith("assessment:") || published.some((item) => String(item._id) === allocation.id)), snapshot.rooms, [], snapshot.assessmentWindows);
        if (conflict) throw new HttpError(409, `Room change would invalidate a published allocation: ${conflict}`);
      }
      return { record };
    });
  }
  if (resource === "timetable") {
    const old = id ? await Timetable.findById(id) : null;
    return roomTransaction([String(data.room), ...(old ? [String(old.room)] : [])], async (session) => {
      const course = await Course.findById(data.course).session(session);
      if (!course || String(course.department) !== data.department) throw new HttpError(422, "Choose a course in the selected department.");
      if (!await Department.exists({ _id: data.department }).session(session)) throw new HttpError(422, "Department not found.");
      const snapshot = await scheduleSnapshot(session);
      const input = resourceSchemas.timetable.parse(body);
      const previous = snapshot.allocations.find((row) => row.id === id);
      const studentIds = previous?.studentIds;
      if (studentIds?.length && (previous?.course !== input.course || previous.academicYear !== input.academicYear ||
        previous.semester !== input.semester || input.classSize < studentIds.length)) {
        throw new HttpError(422, "A section's course and term cannot be changed, and its class size cannot be below its enrollment.");
      }
      if (!studentIds?.length && await Enrollment.exists({ course: input.course, academicYear: input.academicYear, semester: input.semester }).session(session)) {
        throw new HttpError(422, "Generate sections from enrolled students before scheduling this course.");
      }
      if (!studentIds?.length && snapshot.allocations.some((row) => row.studentIds?.length)) {
        throw new HttpError(409, "Cannot save a rosterless allocation alongside enrolled sections.");
      }
      if (data.lecturerId) {
        const lecturer = await requireEligibleLecturer(String(data.lecturerId), String(data.course), session);
        data.lecturer = lecturer.name;
        input.lecturer = lecturer.name;
      }
      const allocation = { ...input, id, studentIds, startsOn: previous?.startsOn, endsOn: previous?.endsOn };
      const suitability = allocationConflict(allocation, [], snapshot.rooms);
      if (suitability) throw new HttpError(422, suitability);
      if (data.status === "published") {
        if (input.lecturer.toLowerCase().startsWith(unassignedLecturerPrefix.toLowerCase())) throw new HttpError(422, "Assign a lecturer before publishing this allocation.");
        const published = await Timetable.find({ status: "published" }).session(session).lean();
        const conflict = allocationConflict(allocation, snapshot.allocations.filter((allocation) => allocation.id?.startsWith("assessment:") || published.some((row) => String(row._id) === allocation.id)), snapshot.rooms, [], snapshot.assessmentWindows);
        if (conflict) throw new HttpError(409, conflict);
        const bookings = await Booking.find({ room: data.room, status: { $in: ["pending", "confirmed"] }, endTime: { $gt: new Date() } }).session(session);
        const conflicts = bookings.filter((booking) => {
          const start = lusakaTime(booking.startTime), end = lusakaTime(booking.endTime);
          return start.day === data.dayOfWeek && occursOnDate(allocation, start.date) && overlaps(start.time, end.time, String(data.startTime), String(data.endTime));
        });
        const ids = conflicts.map((booking) => booking._id);
        if (ids.length) await Booking.updateMany({ _id: { $in: ids } }, { $set: { status: "cancelled", cancellationReason: "timetable_conflict" } }, { session });
        for (const booking of conflicts) {
          await booking.populate("room", "name code building");
          await notifyBookingCancelled({
            bookingId: booking._id,
            studentId: booking.user,
            roomId: booking.room._id,
            roomName: booking.room.name,
            startTime: booking.startTime,
            endTime: booking.endTime,
          }, "timetable_conflict", session);
        }
      }
      const record = id
        ? await model.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true, session })
        : (await model.create([data], { session }))[0];
      return { record };
    });
  }
  if (resource === "courses" || resource === "departments" || resource === "programmes") {
    return roomTransaction([], async (session) => {
      if (resource === "departments" && id) {
        const previous = await Department.findById(id).session(session);
        if (!previous) throw new HttpError(404, "Department not found.");
        const programmes = await Programme.find({ department: id }).session(session).select("code").lean();
        await Student.updateMany({ role: "student", program: { $in: programmes.map((programme) => programme.code) } }, { $set: { department: data.code } }, { session });
      }
      if (resource === "courses" || resource === "programmes") {
        if (!await Department.exists({ _id: data.department }).session(session)) throw new HttpError(422, "Department not found.");
        if (resource === "courses" && id) {
          const previous = await Course.findById(id).session(session);
          if (previous && String(previous.department) !== data.department && await Assessment.exists({ course: id }).session(session)) throw new HttpError(409, "This course has assessment history; its department cannot be changed.");
          if (previous && String(previous.department) !== data.department && await Programme.exists({ courses: id }).session(session)) {
            throw new HttpError(409, "Remove this course from its study programmes before changing its school.");
          }
        }
        if (resource === "courses" && id && await Timetable.exists({ course: id, department: { $ne: data.department } }).session(session)) {
          throw new HttpError(409, "Remove this course's timetable allocations before changing its department.");
        }
        if (resource === "programmes" && id) {
          const previous = await Programme.findById(id).session(session);
          const department = await Department.findById(data.department).session(session);
          if (!previous || !department) throw new HttpError(404, "Programme or department not found.");
          const removedCourses = (previous.courses ?? []).filter((course) => !(data.courses as string[]).includes(String(course)));
          if (removedCourses.length && await Student.exists({
            role: "student", program: previous.code,
            $or: [{ mainCourse: { $in: removedCourses } }, { electiveCourses: { $in: removedCourses } }],
          }).session(session)) throw new HttpError(409, "Students are assigned to one or more courses being removed from this programme.");
          if ((previous.code !== data.code || previous.campus !== data.campus || String(previous.department) !== data.department) && await Assessment.exists({ programme: previous.code }).session(session)) throw new HttpError(409, "This programme has assessment history; create a new programme rather than changing its assignment.");
          await Student.updateMany({ program: previous.code, role: "student" }, { $set: { program: data.code, campus: data.campus, department: department.code } }, { session });
        }
        if (resource === "programmes" && (data.courses as string[]).length) {
          const courseCount = await Course.countDocuments({ _id: { $in: data.courses }, department: data.department }).session(session);
          if (courseCount !== (data.courses as string[]).length) throw new HttpError(422, "Choose existing courses from the programme's school.");
        }
      }
      const record = id ? await model.findByIdAndUpdate(id, { $set: data }, { session, new: true, runValidators: true }) : (await model.create([data], { session }))[0];
      if (!record) throw new HttpError(404, "Record not found.");
      return { record };
    });
  }
  const record = id ? await model.findByIdAndUpdate(id, { $set: data }, { new: true, runValidators: true }) : await model.create(data);
  return { record };
}
export const POST = handler((request: Request, context: Context) => save(request, context, false));
export const PATCH = handler((request: Request, context: Context) => save(request, context, true));
export const DELETE = handler(async (request: Request, context: Context) => {
  const { resource, model } = await resourceContext(context);
  const id = objectId.parse(new URL(request.url).searchParams.get("id"));
  if (resource === "students") throw new HttpError(422, "Deactivate student accounts instead of deleting their history.");
  if (resource === "rooms") {
    return roomTransaction([id], async (session) => {
      if (await Assessment.exists({ room: id }).session(session) || await Booking.exists({ room: id }).session(session) || await Timetable.exists({ room: id }).session(session)) throw new HttpError(409, "This room has booking, assessment or timetable history. Mark it unavailable instead.");
      await model.deleteOne({ _id: id }, { session });
      return { deleted: true };
    });
  }
  if (resource === "departments" || resource === "courses" || resource === "programmes") {
    return roomTransaction([], async (session) => {
      if (resource !== "programmes" && await Assessment.exists({ [resource === "courses" ? "course" : "department"]: id }).session(session)) throw new HttpError(409, "This record has assessment history.");
      if (resource === "departments" && (await Programme.exists({ department: id }).session(session) || await Course.exists({ department: id }).session(session) || await Timetable.exists({ department: id }).session(session))) throw new HttpError(409, "This department still has programmes, courses or timetable allocations.");
      if (resource === "programmes") {
        const programme = await Programme.findById(id).session(session);
        if (programme && (await Assessment.exists({ programme: programme.code }).session(session) || await Student.exists({ program: programme.code, role: "student" }).session(session))) throw new HttpError(409, "This programme has students or assessment history.");
      }
      if (resource === "courses" && (await Timetable.exists({ course: id }).session(session) || await Enrollment.exists({ course: id }).session(session) ||
        await Programme.exists({ courses: id }).session(session) || await Student.exists({ $or: [{ mainCourse: id }, { electiveCourses: id }] }).session(session))) {
        throw new HttpError(409, "This course is still used by a programme, student assignment, timetable or enrollment.");
      }
      if (!(await model.deleteOne({ _id: id }, { session })).deletedCount) throw new HttpError(404, "Record not found.");
      return { deleted: true };
    });
  }
  if (resource === "timetable") {
    const row = await Timetable.findById(id);
    if (!row) throw new HttpError(404, "Record not found.");
    if (row.enrollmentManaged) {
      await requireStaff("admin");
      if (new URL(request.url).searchParams.get("entireCourse") !== "true") throw new HttpError(422, "Remove all sections of this course and term together.");
      return roomTransaction([], async (session) => {
        const current = await Timetable.findById(id).session(session);
        if (!current) throw new HttpError(404, "Record not found.");
        const result = await Timetable.deleteMany({ course: current.course, academicYear: current.academicYear, semester: current.semester, enrollmentManaged: true }, { session });
        return { deleted: true, count: result.deletedCount };
      });
    }
    return roomTransaction([String(row.room)], async (session) => {
      await model.deleteOne({ _id: id }, { session });
      return { deleted: true };
    });
  }
  if (!(await model.deleteOne({ _id: id })).deletedCount) throw new HttpError(404, "Record not found.");
  return { deleted: true };
});
