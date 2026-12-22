import "server-only";
import { createHash } from "node:crypto";
import type { ClientSession } from "mongoose";
import { AcademicTerm, Booking, Course, Department, Enrollment, Room, ScheduleBatch, ScheduleJob, Student, Timetable } from "./models";
import { generateSchedule, expandEnrollmentDemands, allocationConflict, minutes, teachingTypes, type Allocation, type AssessmentWindow, type ScheduleInput, type ScheduleResult, type TeachingRoom } from "./scheduler";
import { lusakaTime } from "./policy";
import { roomTransaction } from "./service";
import { HttpError } from "@/lib/server/http";
import { Assessment } from "./assessment-models";
import { inheritedSectionPolicy, planPreparedSchoolSchedule, planSchoolScheduleAsync, unassignedLecturerPrefix, type SchoolScheduleProgress } from "./school-scheduler";
import type { z } from "zod";
import type { schoolScheduleInput } from "./school-scheduler-policy";
import { requireEligibleLecturer } from "./lecturer-service";
import { connectToDatabase } from "@/lib/database";
import { campusFor } from "./geography";

export async function scheduleSnapshot(session?: ClientSession) {
  const roomRows = await Room.find().sort({ _id: 1 }).session(session ?? null).lean();
  const courseRows = await Course.find().sort({ _id: 1 }).session(session ?? null).lean();
  const departmentRows = await Department.find().sort({ _id: 1 }).session(session ?? null).lean();
  const timetableRows = await Timetable.find().select("+studentIds").sort({ _id: 1 }).session(session ?? null).lean();
  const enrollmentRows = await Enrollment.find().sort({ _id: 1 }).session(session ?? null).lean();
  const enrolledStudents = await Student.find({ _id: { $in: enrollmentRows.map((row) => row.student) } })
    .select("_id campus role status").sort({ _id: 1 }).session(session ?? null).lean();
  const termRows = await AcademicTerm.find().sort({ _id: 1 }).session(session ?? null).lean();
  const bookingRows = await Booking.find({ status: { $in: ["pending", "confirmed"] }, endTime: { $gt: new Date() } }).sort({ _id: 1 }).session(session ?? null).lean();
  const assessmentRows = await Assessment.find({ status: "published", endTime: { $gt: new Date() } }).sort({ _id: 1 }).session(session ?? null).lean();
  const legacyAudiences = assessmentRows.filter((row) => row.audience !== "enrolled");
  const legacyStudents = legacyAudiences.length ? await Student.find({ role: "student", status: "active",
    $or: legacyAudiences.map((row) => ({ program: row.programme, year: row.year })) }).select("_id program year").session(session ?? null).lean() : [];
  const rooms: TeachingRoom[] = roomRows.map((room) => ({
    id: String(room._id), code: room.code, name: room.name, capacity: room.capacity, spaceType: room.spaceType,
    isAvailable: room.isAvailable, equipment: room.equipment,
    point: typeof room.latitude === "number" && typeof room.longitude === "number" ? { latitude: room.latitude, longitude: room.longitude } :
      room.location?.coordinates?.length === 2 ? { latitude: room.location.coordinates[1], longitude: room.location.coordinates[0] } : null,
  }));
  const allocations: Allocation[] = timetableRows.map((row) => ({
    id: String(row._id), academicYear: row.academicYear, semester: row.semester, department: String(row.department), course: String(row.course),
    room: String(row.room), cohort: row.cohort ?? "", lecturer: row.lecturer ?? "",
    lecturerId: row.lecturerId ? String(row.lecturerId) : undefined, dayOfWeek: row.dayOfWeek,
    startTime: row.startTime, endTime: row.endTime, classSize: row.classSize, requiredEquipment: row.requiredEquipment, roomType: row.roomType ?? undefined,
    studentIds: row.studentIds?.map(String),
    startsOn: row.startsOn ?? undefined, endsOn: row.endsOn ?? undefined,
  }));
  const bookings = bookingRows.map((row) => {
    const start = lusakaTime(row.startTime), end = lusakaTime(row.endTime);
    return { room: String(row.room), dayOfWeek: start.day, startTime: start.time, endTime: end.time, date: start.date };
  });
  const assessmentWindows: AssessmentWindow[] = [];
  const assessmentAudiences: AssessmentWindow[] = [];
  const enrollmentAudiences = new Map<string, string[]>();
  for (const enrollment of enrollmentRows) {
    const key = JSON.stringify([String(enrollment.course), enrollment.academicYear, enrollment.semester]);
    if (!enrollmentAudiences.has(key)) enrollmentAudiences.set(key, []);
    enrollmentAudiences.get(key)!.push(String(enrollment.student));
  }
  const programmeAudiences = new Map<string, string[]>();
  for (const student of legacyStudents) {
    const key = JSON.stringify([student.program, student.year]);
    if (!programmeAudiences.has(key)) programmeAudiences.set(key, []);
    programmeAudiences.get(key)!.push(String(student._id));
  }
  for (const row of assessmentRows) {
    const studentIds = row.audience === "enrolled"
      ? enrollmentAudiences.get(JSON.stringify([String(row.course), row.academicYear, row.semester])) ?? []
      : programmeAudiences.get(JSON.stringify([row.programme, row.year])) ?? [];
    const audience = { id: String(row._id), start: row.startTime.getTime(), end: row.endTime.getTime(), studentIds: new Set(studentIds) };
    assessmentAudiences.push(audience);
    if (row.mode === "online") {
      assessmentWindows.push(audience);
      continue;
    }
    const start = lusakaTime(row.startTime), end = lusakaTime(row.endTime);
    allocations.push({ id: `assessment:${row._id}`, course: String(row.course), department: String(row.department), room: String(row.room),
      cohort: row.cohort, lecturer: row.lecturer, academicYear: "", semester: "", dayOfWeek: start.day, startTime: start.time, endTime: end.time, classSize: row.classSize, startsOn: start.date, endsOn: start.date, studentIds });
  }
  // Ignore scheduleVersion: the transaction itself increments it before this snapshot.
  const fingerprint = createHash("sha256").update(JSON.stringify({
    rooms, courses: courseRows, departments: departmentRows, timetable: timetableRows, enrollments: enrollmentRows, enrolledStudents, terms: termRows, bookings: bookingRows, assessments: assessmentRows, legacyStudents,
  })).digest("hex");
  return { rooms, allocations, assessmentWindows, assessmentAudiences, bookings, courses: courseRows, departments: departmentRows, enrollments: enrollmentRows, enrolledStudents, terms: termRows, fingerprint };
}
type ScheduleJobProgress = { progress: number; message: string };

export async function previewSchoolSchedule(owner: string, input: z.infer<typeof schoolScheduleInput>,
  reportProgress?: (progress: ScheduleJobProgress) => void | Promise<void>) {
  const snapshot = await roomTransaction([], (session) => scheduleSnapshot(session));
  const buildPreview = async () => {
    await reportProgress?.({ progress: 8, message: "Campus data loaded. Building course sections..." });
    const term = snapshot.terms.find((row) => row.academicYear === input.academicYear && row.semester === input.semester);
    if (!term) throw new HttpError(422, "Create the academic term and its teaching dates before planning.");
    if (snapshot.allocations.some((row) => !row.id?.startsWith("assessment:") && !row.studentIds?.length)) {
      throw new HttpError(409, "Existing timetable allocations have no student rosters. Remove or replace them before enrollment-based planning.");
    }
    const roster = new Map<string, string[]>();
    for (const row of snapshot.enrollments) {
      if (row.academicYear !== input.academicYear || row.semester !== input.semester) continue;
      const course = String(row.course);
      if (!roster.has(course)) roster.set(course, []);
      roster.get(course)!.push(String(row.student));
    }
    if (!roster.size) throw new HttpError(422, "No course enrollments were found for this term.");
    const students = new Map(snapshot.enrolledStudents.map((student) => [String(student._id), student]));
    const assigned = new Map<string, Set<string>>();
    for (const row of snapshot.allocations) {
      if (row.academicYear !== input.academicYear || row.semester !== input.semester || !row.studentIds?.length) continue;
      if (!assigned.has(row.course)) assigned.set(row.course, new Set());
      row.studentIds.forEach((student) => assigned.get(row.course)!.add(student));
    }
    const demands: ScheduleInput["demands"] = [];
    for (const [courseId, studentIds] of roster) {
      const course = snapshot.courses.find((row) => String(row._id) === courseId);
      if (!course || !snapshot.departments.some((row) => String(row._id) === String(course.department))) throw new HttpError(422, "An enrolled course or its school is missing.");
      const members = studentIds.map((id) => students.get(id));
      if (members.some((student) => !student || student.role !== "student" || student.status !== "active" || !student.campus)) {
        throw new HttpError(422, `${course.code} has missing, inactive or campus-unassigned students. Correct its roster first.`);
      }
      const campuses = new Set(members.map((student) => student!.campus));
      if (campuses.size !== 1) throw new HttpError(422, `${course.code} has students assigned to multiple campuses. This scheduler cannot split a course roster by campus.`);
      const campus = members[0]!.campus;
      if (campus !== "main" && campus !== "ridgeway") throw new HttpError(422, `${course.code} has an invalid campus assignment.`);
      const { classSize, roomType, lecturer } = inheritedSectionPolicy(snapshot.allocations, input.academicYear, input.semester, courseId, {
        ...input, lecturer: `${unassignedLecturerPrefix} ${course.code}`,
      });
      demands.push({ course: courseId, department: String(course.department), cohort: course.code,
        lecturer: lecturer ?? `${unassignedLecturerPrefix} ${course.code}`, campus, classSize,
        weeklySessions: input.weeklySessions, durationMinutes: input.durationMinutes, roomType,
        equipment: [], useEnrollments: true, maxSections: 40 });
    }
    demands.sort((a, b) => a.cohort.localeCompare(b.cohort));
    await reportProgress?.({ progress: 12, message: `Prepared ${demands.length} enrolled course${demands.length === 1 ? "" : "s"}.` });
    const planned = await planSchoolScheduleAsync({ academicYear: input.academicYear, semester: input.semester, demands,
      startsOn: term.startsOn, endsOn: term.endsOn }, snapshot.rooms, snapshot.allocations, snapshot.bookings, snapshot.assessmentWindows, roster, assigned,
      async (progress: SchoolScheduleProgress) => {
      const start = progress.pass === 1 ? 12 : 76;
      const span = progress.pass === 1 ? 64 : 20;
      await reportProgress?.({
        progress: start + Math.round(progress.completed / Math.max(1, progress.total) * span),
        message: `Planning pass ${progress.pass}: ${progress.completed} of ${progress.total} sessions checked.`,
      });
    });
    if ("error" in planned) throw new HttpError(422, planned.error);
    if (!planned.result.metrics.requested) throw new HttpError(422, "All enrolled students are already assigned to sections.");
    planned.result.warnings.unshift("Session lengths, frequency, room type and section size are assumptions. Lecturers are unassigned. Verify every draft before publication.");
    const expiresAt = new Date(Date.now() + 15 * 60000);
    const [batch] = await ScheduleBatch.create([{ owner, fingerprint: snapshot.fingerprint, result: planned.result, expiresAt }]);
    return { previewId: String(batch._id), expiresAt, demands: demands.map(({ course, cohort }) => ({ course, cohort })),
      ...planned.result, allocations: planned.result.allocations.map((row) => ({ ...row, studentIds: undefined })) };
  };
  return buildPreview();
}

export async function startSchoolScheduleJob(owner: string, input: z.infer<typeof schoolScheduleInput>) {
  await connectToDatabase();
  const job = await ScheduleJob.create({
    owner, input, expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return { jobId: String(job._id) };
}

export async function runSchoolScheduleJob(owner: string, jobId: string) {
  await connectToDatabase();
  const job = await ScheduleJob.findOneAndUpdate(
    { _id: jobId, owner, status: "queued" },
    { $set: { status: "running", progress: 1, progressMessage: "Loading campus data...", estimatedCompletionAt: null, startedAt: new Date() } },
    { new: true },
  );
  if (!job) return;
  try {
    const startedAt = Date.now();
    let lastPersistedProgress = -1;
    let lastPersistedAt = 0;
    const reportProgress = async ({ progress, message }: ScheduleJobProgress) => {
      const now = Date.now();
      const bounded = Math.max(0, Math.min(99, Math.round(progress)));
      if (bounded === lastPersistedProgress || (now - lastPersistedAt < 500 && bounded < 99)) return;
      const elapsed = now - startedAt;
      await ScheduleJob.updateOne({ _id: jobId, owner, status: "running" }, {
        $set: {
          progress: bounded,
          progressMessage: message,
          estimatedCompletionAt: bounded >= 5 && bounded < 100
            ? new Date(now + elapsed * (100 - bounded) / bounded)
            : null,
        },
      });
      lastPersistedProgress = bounded;
      lastPersistedAt = now;
    };
    const result = await previewSchoolSchedule(owner, job.input, reportProgress);
    await ScheduleJob.updateOne({ _id: jobId, owner }, {
      $set: { status: "completed", progress: 100, progressMessage: "Timetable preview ready.", estimatedCompletionAt: null, result, completedAt: new Date() },
    });
  } catch (cause) {
    const message = cause instanceof HttpError ? cause.message : "The timetable planner failed unexpectedly. Please retry.";
    console.error("[schedule] school-wide preview failed", cause);
    await ScheduleJob.updateOne({ _id: jobId, owner }, {
      $set: { status: "failed", progress: 100, progressMessage: message, estimatedCompletionAt: null, error: message, completedAt: new Date() },
    });
  }
}

export async function getSchoolScheduleJob(owner: string, jobId: string) {
  await connectToDatabase();
  const job = await ScheduleJob.findOne({ _id: jobId, owner }).lean();
  if (!job) throw new HttpError(404, "Timetable planning job not found.");
  const progress = { percent: job.progress ?? 0, message: job.progressMessage || (job.status === "queued" ? "Waiting to start..." : "Planning timetable..."),
    estimatedSecondsRemaining: job.estimatedCompletionAt
      ? Math.max(0, Math.ceil((new Date(job.estimatedCompletionAt).getTime() - Date.now()) / 1000))
      : null };
  if (job.status === "completed") return { status: "completed" as const, result: job.result, progress: { ...progress, percent: 100 } };
  if (job.status === "failed") return { status: "failed" as const, error: job.error || "Timetable planning failed.", progress: { ...progress, percent: 100 } };
  return { status: job.status as "queued" | "running", progress };
}

export async function previewSchedule(owner: string, input: ScheduleInput) {
  return roomTransaction([], async (session) => {
    for (const demand of input.demands) {
      if (!demand.lecturerId) throw new HttpError(422, "Choose a lecturer assigned to every course requirement.");
      const lecturer = await requireEligibleLecturer(demand.lecturerId, demand.course, session);
      demand.lecturer = lecturer.name;
    }
    const snapshot = await scheduleSnapshot(session);
    const roster = new Map<string, string[]>();
    for (const enrollment of snapshot.enrollments) {
      if (enrollment.academicYear !== input.academicYear || enrollment.semester !== input.semester) continue;
      const course = String(enrollment.course);
      if (!roster.has(course)) roster.set(course, []);
      roster.get(course)!.push(String(enrollment.student));
    }
    for (const demand of input.demands) {
      const course = snapshot.courses.find((course) => String(course._id) === demand.course);
      if (!course || String(course.department) !== demand.department ||
        !snapshot.departments.some((department) => String(department._id) === demand.department)) throw new HttpError(422, "Select a course in an existing department.");
      if (roster.has(demand.course) && !demand.useEnrollments) throw new HttpError(422, "This course has enrolled students. Enable enrollment-based sections.");
    }
    if (input.demands.some((demand) => demand.useEnrollments) && input.demands.some((demand) => !demand.useEnrollments)) {
      throw new HttpError(422, "Do not mix enrollment-based and rosterless requirements in one preview.");
    }
    if (input.demands.some((demand) => !demand.useEnrollments) && snapshot.allocations.some((row) => row.studentIds?.length)) {
      throw new HttpError(409, "Rosterless requirements cannot be planned alongside enrolled sections.");
    }
    if (input.demands.some((demand) => demand.useEnrollments) &&
      snapshot.allocations.some((row) => !row.id?.startsWith("assessment:") && !row.studentIds?.length)) {
      throw new HttpError(409, "Existing timetable allocations have no student rosters. Remove or replace them before enrollment-based planning.");
    }
    const assigned = new Map<string, Set<string>>();
    for (const row of snapshot.allocations) {
      if (row.academicYear !== input.academicYear || row.semester !== input.semester || !row.studentIds?.length) continue;
      if (!assigned.has(row.course)) assigned.set(row.course, new Set());
      for (const student of row.studentIds) assigned.get(row.course)!.add(student);
    }
    const expanded = expandEnrollmentDemands(input, snapshot.rooms, roster, assigned);
    if ("error" in expanded) throw new HttpError(422, expanded.error);
    if (input.demands.some((demand) => demand.useEnrollments)) {
      const term = snapshot.terms.find((row) => row.academicYear === input.academicYear && row.semester === input.semester);
      if (!term) throw new HttpError(422, "Create the academic term and its teaching dates before planning enrolled sections.");
      expanded.input.startsOn = term.startsOn;
      expanded.input.endsOn = term.endsOn;
    }
    const result = generateSchedule(expanded.input, snapshot.rooms, snapshot.allocations, snapshot.bookings, snapshot.assessmentWindows);
    if (expanded.deferredSections) result.warnings.push(`${expanded.deferredSections} additional sections remain for a later preview. Save this batch, then generate another with the same requirements.`);
    const expiresAt = new Date(Date.now() + 15 * 60000);
    const [batch] = await ScheduleBatch.create([{ owner, fingerprint: snapshot.fingerprint, result, expiresAt }], { session });
    return { previewId: String(batch._id), expiresAt, ...result,
      allocations: result.allocations.map((row) => ({ ...row, studentIds: undefined })) };
  });
}
export async function commitSchedule(owner: string, previewId: string, allowPartial: boolean, lecturerAssignments: Record<string, string> = {}) {
  await connectToDatabase();
  const preview = await ScheduleBatch.findOne({ _id: previewId, owner }).lean();
  if (!preview) throw new HttpError(404, "Timetable preview not found.");
  if (preview.status === "completed") return { created: preview.allocationIds.length, allocationIds: preview.allocationIds };
  if (preview.expiresAt <= new Date()) throw new HttpError(410, "Timetable preview expired. Generate a fresh preview.");
  const result = preview.result as ScheduleResult;
  if (!result.allocations.length) throw new HttpError(422, "No sessions could be allocated. Verify rooms and requirements.");
  if (result.unscheduled.length && result.allocations.some((row) => row.studentIds?.length)) throw new HttpError(422, "Enrollment-based sections must have all sessions scheduled. Revise this preview before saving.");
  if (result.unscheduled.length && !allowPartial) throw new HttpError(422, "Some sessions remain unallocated. Explicitly accept a partial draft or revise requirements.");
  const snapshot = await scheduleSnapshot();
  if (snapshot.fingerprint !== preview.fingerprint) throw new HttpError(409, "Campus data changed. Generate a fresh preview before saving.");
  const resolvedLecturers = new Map<string, { lecturerId: string; lecturer: string }>();
  for (const [course, lecturerId] of Object.entries(lecturerAssignments)) {
    const lecturer = await requireEligibleLecturer(lecturerId, course);
    resolvedLecturers.set(course, { lecturerId, lecturer: lecturer.name });
  }
  result.allocations = result.allocations.map((row) => {
    const assignment = resolvedLecturers.get(row.course);
    return assignment ? { ...row, ...assignment } : row;
  });
  const existing = [...snapshot.allocations];
  let hasAssignedLecturerConflict = false;
  const checked = [...existing];
  for (const row of result.allocations) {
    if (allocationConflict(row, checked, snapshot.rooms,
      row.studentIds?.length ? [] : snapshot.bookings, snapshot.assessmentWindows)) {
      hasAssignedLecturerConflict = true;
      break;
    }
    checked.push(row);
  }
  if (hasAssignedLecturerConflict && resolvedLecturers.size) {
    const sectionGroups = new Map<string, typeof result.allocations>();
    for (const row of result.allocations) {
      const key = `${row.demandIndex}:${row.sectionNumber ?? 1}`;
      if (!sectionGroups.has(key)) sectionGroups.set(key, []);
      sectionGroups.get(key)!.push(row);
    }
    const demands = [...sectionGroups.values()].map((rows) => {
      const row = rows[0];
      const room = snapshot.rooms.find((candidate) => candidate.id === row.room);
      const campus = room?.point ? campusFor(room.point)?.id : undefined;
      if (!campus) throw new HttpError(422, "A generated session has an unverified room location. Generate a fresh preview.");
      const assignment = resolvedLecturers.get(row.course);
      const roomType = teachingTypes.find((type) => type === row.roomType);
      if (!roomType) throw new HttpError(422, "A generated session has an invalid room type. Generate a fresh preview.");
      return {
        course: row.course, department: row.department, cohort: row.cohort,
        lecturer: assignment?.lecturer ?? row.lecturer, lecturerId: assignment?.lecturerId ?? row.lecturerId,
        campus, classSize: row.classSize,
        weeklySessions: rows.length,
        durationMinutes: minutes(row.endTime) - minutes(row.startTime),
        roomType, equipment: row.requiredEquipment,
        useEnrollments: Boolean(row.studentIds?.length), maxSections: 40,
        studentIds: row.studentIds, sourceDemandIndex: row.demandIndex,
        sectionNumber: row.sectionNumber,
      };
    });
    const first = result.allocations[0];
    const repaired = planPreparedSchoolSchedule({
      academicYear: first.academicYear, semester: first.semester,
      startsOn: first.startsOn, endsOn: first.endsOn, demands,
    }, snapshot.rooms, snapshot.allocations, snapshot.bookings, snapshot.assessmentWindows);
    if (repaired.unscheduled.length) {
      throw new HttpError(409, `Lecturer assignments create timetable conflicts. ${repaired.unscheduled.length} session${repaired.unscheduled.length === 1 ? "" : "s"} could not be relocated; choose a different lecturer or revise room assumptions.`);
    }
    repaired.warnings.unshift(...result.warnings, "Generated sessions were relocated to avoid conflicts introduced by the selected lecturers.");
    result.allocations = repaired.allocations;
    result.unscheduled = repaired.unscheduled;
    result.metrics = repaired.metrics;
    result.warnings = repaired.warnings;
  }
  return roomTransaction([], async (session) => {
    const batch = await ScheduleBatch.findOne({ _id: previewId, owner }).session(session);
    if (!batch) throw new HttpError(404, "Timetable preview not found.");
    if (batch.status === "completed") return { created: batch.allocationIds.length, allocationIds: batch.allocationIds };
    if (batch.expiresAt <= new Date()) throw new HttpError(410, "Timetable preview expired. Generate a fresh preview.");
    const finalSnapshot = await scheduleSnapshot(session);
    if (finalSnapshot.fingerprint !== preview.fingerprint) throw new HttpError(409, "Campus data changed. Generate a fresh preview before saving.");
    const finalExisting = [...finalSnapshot.allocations];
    for (const row of result.allocations) {
      const conflict = allocationConflict(row, finalExisting, finalSnapshot.rooms,
        row.studentIds?.length ? [] : finalSnapshot.bookings, finalSnapshot.assessmentWindows);
      if (conflict) throw new HttpError(409, conflict);
      finalExisting.push(row);
    }
    const records = await Timetable.create(result.allocations.map(({ demandIndex, sessionNumber, sectionNumber, ...row }) => ({
      ...row, enrollmentManaged: Boolean(row.studentIds?.length), status: "draft", notes: `Smart allocation: demand ${demandIndex + 1}${sectionNumber ? `, section ${sectionNumber}` : ""}, session ${sessionNumber}. Verify estimated walking routes before publication.`,
    })), { session, ordered: true });
    batch.status = "completed";
    batch.allocationIds = records.map((record) => record._id);
    await batch.save({ session });
    return { created: records.length, allocationIds: batch.allocationIds };
  });
}
