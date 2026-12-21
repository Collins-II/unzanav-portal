import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith("@/")) {
      let url = new URL(`../../${specifier.slice(2)}.ts`, import.meta.url);
      if (!existsSync(fileURLToPath(url))) url = new URL(`../../${specifier.slice(2)}/index.ts`, import.meta.url);
      return nextResolve(url.href, context);
    }
    if (specifier.startsWith(".") && !specifier.endsWith(".ts")) {
      const url = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(fileURLToPath(url))) return nextResolve(url.href, context);
    }
    return nextResolve(specifier, context);
  },
});
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
mock.module("server-only", { namedExports: {} });
const course = "200000000000000000000001", department = "100000000000000000000001";
const room = "300000000000000000000001";
let snapshot, assessmentFilter, created;
const chain = (result) => ({ select() { return this; }, sort() { return this; }, session() { return this; }, lean: async () => result });
mock.module(new URL("./models.ts", import.meta.url).href, { namedExports: {
  AcademicTerm: { exists: () => ({ session: async () => true }) },
  Course: { findById: () => ({ session: async () => ({ department }) }) },
  Programme: { findOne: () => ({ session: async () => ({ department, campus: "main" }) }) },
  Enrollment: { find: () => chain([{ student: "carry", course, academicYear: "2030", semester: "1" }]) },
  Student: { find: () => chain([]), findOne: () => ({ session: async () => ({ _id: "carry", program: "CS", year: "2" }) }) },
} });
mock.module(new URL("./assessment-models.ts", import.meta.url).href, { namedExports: {
  Assessment: {
    exists: () => ({ session: async () => false }),
    find: (filter) => { assessmentFilter = filter; return chain([]); },
    create: async (records) => { created = records[0]; return records; },
  },
  AssessmentAttempt: { find: () => ({ session: async () => [] }) },
} });
mock.module(new URL("./service.ts", import.meta.url).href, { namedExports: {
  roomTransaction: async (_rooms, callback) => callback({}),
} });
mock.module(new URL("./schedule-service.ts", import.meta.url).href, { namedExports: {
  scheduleSnapshot: async () => snapshot,
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: { HttpError } });
const { saveAssessment, studentAssessments } = await import("./assessment-service.ts");
const input = {
  title: "Carry-over test", kind: "quiz", mode: "online", course, programme: "CS", year: "1", audience: "enrolled",
  academicYear: "2030", semester: "1", cohort: "Year 1", lecturer: "Lecturer", room: null, classSize: 1,
  startTime: "2030-01-07T06:00:00Z", endTime: "2030-01-07T08:00:00Z", durationMinutes: 30, status: "published",
  questions: [{ prompt: "Question", options: ["A", "B"], correctOption: 0, points: 1 }],
};
beforeEach(() => {
  created = null;
  snapshot = { rooms: [], allocations: [], bookings: [], assessmentWindows: [], assessmentAudiences: [] };
});

test("enrolled carry-over student blocks a conflicting online assessment and teaching session", async () => {
  snapshot.assessmentAudiences = [{ id: "other", start: Date.parse(input.startTime), end: Date.parse(input.endTime), studentIds: new Set(["carry"]) }];
  await assert.rejects(saveAssessment(input), { status: 409 });
  assert.equal(created, null);
  snapshot.assessmentAudiences = [];
  snapshot.allocations = [{ course, department, room, cohort: "Year 2", lecturer: "Other", dayOfWeek: 1,
    startTime: "08:00", endTime: "09:00", startsOn: "2030-01-07", endsOn: "2030-04-01", studentIds: ["carry"] }];
  await assert.rejects(saveAssessment(input), { status: 409 });
  snapshot.allocations[0].studentIds = ["another"];
  await saveAssessment(input);
  assert.equal(created.audience, "enrolled");
});

test("student assessment lookup includes term-specific enrollments as well as legacy audience", async () => {
  await studentAssessments({ id: "carry" });
  assert.deepEqual(assessmentFilter.$or, [
    { audience: { $ne: "enrolled" }, programme: "CS", year: "2" },
    { audience: "enrolled", course, academicYear: "2030", semester: "1" },
  ]);
});

test("in-person assessments reject a carry-over student's overlapping teaching in another room", async () => {
  const otherRoom = "300000000000000000000002";
  snapshot.rooms = [room, otherRoom].map((id) => ({ id, code: id, name: "Room", capacity: 30,
    isAvailable: true, spaceType: "lecture_room", equipment: [], point: { latitude: -15.3948733, longitude: 28.3315259 } }));
  snapshot.allocations = [{ course, department, room: otherRoom, cohort: "Year 2", lecturer: "Other", dayOfWeek: 1,
    startTime: "08:00", endTime: "09:00", startsOn: "2030-01-07", endsOn: "2030-04-01", studentIds: ["carry"] }];
  await assert.rejects(saveAssessment({ ...input, mode: "in_person", room, questions: [] }), { status: 409 });
  assert.equal(created, null);
});
