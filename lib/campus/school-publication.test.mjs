import assert from "node:assert/strict";
import { mock, test } from "node:test";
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
    return nextResolve(specifier, context);
  },
});
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const department = "100000000000000000000001", course = "200000000000000000000001", room = "300000000000000000000001";
const chain = (value) => ({ session: async () => value });
let created = 0;
const timetable = {
  find: () => ({ session: () => ({ lean: async () => [] }) }),
  create: async () => { created++; return [{ _id: "400000000000000000000001" }]; },
};
mock.module(new URL("./models.ts", import.meta.url).href, { namedExports: {
  Course: { findById: () => chain({ department }) }, Department: { exists: () => chain(true) },
  Enrollment: { exists: () => chain(false) }, Timetable: timetable,
  Announcement: {}, Booking: { find: () => chain([]) }, Programme: {}, Room: {}, Student: {}, AcademicTerm: {},
} });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: { requireStaff: async () => ({}), hashPassword: async () => "" } });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, readJson: async (request) => request.json(),
  handler: (fn) => async (...args) => {
    try { return Response.json(await fn(...args)); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 500 }); }
  },
} });
mock.module(new URL("./service.ts", import.meta.url).href, { namedExports: { roomTransaction: async (_rooms, callback) => callback({}) } });
mock.module(new URL("./programme-service.ts", import.meta.url).href, { namedExports: { programmeAssignment: async () => ({}) } });
mock.module(new URL("./schedule-service.ts", import.meta.url).href, { namedExports: { scheduleSnapshot: async () => ({
  allocations: [], assessmentWindows: [], rooms: [{ id: room, code: "R", name: "Room", capacity: 30,
    spaceType: "lecture_room", isAvailable: true, equipment: [], point: { latitude: -15.3948733, longitude: 28.3315259 } }],
}) } });
mock.module(new URL("./assessment-models.ts", import.meta.url).href, { namedExports: { Assessment: {} } });

const { POST } = await import("../../app/api/campus/[resource]/route.ts");
const context = { params: Promise.resolve({ resource: "timetable" }) };
const request = (lecturer) => new Request("http://localhost/api/campus/timetable", { method: "POST", body: JSON.stringify({
  academicYear: "2027", semester: "1", department, course, room, cohort: "Group", lecturer,
  dayOfWeek: 1, startTime: "08:00", endTime: "09:00", notes: "", status: "published",
  classSize: 1, requiredEquipment: [], roomType: "lecture_room",
}) });

test("publishing rejects unassigned lecturers and accepts a named lecturer", async () => {
  created = 0;
  const missing = await POST(request("Unassigned lecturer: ABC"), context);
  assert.equal(missing.status, 422);
  assert.match((await missing.json()).error, /Assign a lecturer/);
  assert.equal(created, 0);
  assert.equal((await POST(request("Lecturer A"), context)).status, 200);
  assert.equal(created, 1);
});
