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
    return nextResolve(specifier, context);
  },
});
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
let authorized, locked, assessmentLocked, inserted, filter;
const student = {
  _id: "111111111111111111111111", studentId: "STUDENT1", status: "active",
  mainCourse: null, electiveCourses: [], populate: async function () { return this; },
};
const course = { _id: "222222222222222222222222", code: "COURSE1" };
const query = (value) => ({ session() { return this; }, lean: async () => value });
const timetableQuery = {
  populate() { return this; }, sort() { return this; }, lean: async () => [{ course: course._id }],
};
mock.module(new URL("./models.ts", import.meta.url).href, { namedExports: {
  Student: { find: () => query([student]) },
  Course: { find: () => query([course]) },
  Enrollment: { insertMany: async (records) => { inserted = records; } },
  Timetable: {
    exists: () => ({ session: async () => locked }),
    find: (value) => { filter = value; return timetableQuery; },
  },
  Department: { find: () => ({ select() { return this; }, sort() { return this; }, lean: async () => [] }) },
  Announcement: { find: () => ({ select() { return this; }, sort() { return this; }, lean: async () => [] }) },
} });
mock.module(new URL("./service.ts", import.meta.url).href, { namedExports: {
  roomTransaction: async (_rooms, callback) => callback({}),
  requireIntegration: () => { if (!authorized) throw new HttpError(401, "Invalid integration key."); },
  activeStudent: async () => student,
} });
mock.module(new URL("./assessment-models.ts", import.meta.url).href, { namedExports: {
  Assessment: { exists: () => ({ session: async () => assessmentLocked }) },
} });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async () => { if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "staff" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, rateLimit: () => {}, readJson: async (request) => request.json(),
  handler: (fn) => async (...args) => {
    try { return Response.json(await fn(...args)); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); }
  },
} });
const enrollment = await import("../../app/api/campus/enrollments/route.ts");
const personal = await import("../../app/api/integration/student-timetable/route.ts");
const body = { academicYear: "2027", semester: "1", rows: [{ studentId: "student1", courseCode: "course1", carryOver: true }] };
const request = (value) => new Request("http://localhost/api/campus/enrollments", { method: "POST", body: JSON.stringify(value) });
beforeEach(() => { authorized = true; locked = false; assessmentLocked = false; inserted = null; filter = null; });

test("enrollment requires an administrator and refuses roster changes after scheduling", async () => {
  authorized = false;
  assert.equal((await enrollment.POST(request(body))).status, 403);
  authorized = true; locked = true;
  assert.equal((await enrollment.POST(request(body))).status, 409);
  assert.equal(inserted, null);
  locked = false;
  assert.equal((await enrollment.POST(request(body))).status, 200);
  assert.equal(inserted[0].student, student._id);
  assert.equal(inserted[0].carryOver, true);
});

test("published enrollment-based assessments protect their course roster", async () => {
  assessmentLocked = true;
  assert.equal((await enrollment.POST(request(body))).status, 409);
  assert.equal(inserted, null);
});

test("personal timetable queries only published sections for the authenticated student", async () => {
  authorized = false;
  assert.equal((await personal.GET(new Request("http://localhost/api?studentId=STUDENT1"))).status, 401);
  authorized = true;
  assert.equal((await personal.GET(new Request("http://localhost/api?studentId=STUDENT1"))).status, 200);
  assert.deepEqual(filter, { status: "published", studentIds: student._id });
});
