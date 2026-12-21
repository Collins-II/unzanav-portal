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
let saved;
const student = {
  exists: async () => true,
  findById: () => ({ session: async () => ({ loginDisabled: true }) }),
  findByIdAndUpdate: async (_id, update) => { saved = update.$set; return { _id: "111111111111111111111111" }; },
};
mock.module(new URL("./models.ts", import.meta.url).href, { namedExports: {
  Student: student, Announcement: {}, Booking: {}, Course: {}, Department: {}, Enrollment: {},
  Programme: {}, Room: {}, Timetable: {}, AcademicTerm: {},
} });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async () => ({}), hashPassword: async () => "hashed",
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, readJson: async (request) => request.json(),
  handler: (fn) => async (...args) => {
    try { return Response.json(await fn(...args)); }
    catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); }
  },
} });
mock.module(new URL("./service.ts", import.meta.url).href, { namedExports: { roomTransaction: async (_rooms, callback) => callback({}) } });
mock.module(new URL("./programme-service.ts", import.meta.url).href, { namedExports: { programmeAssignment: async () => ({}) } });
mock.module(new URL("./schedule-service.ts", import.meta.url).href, { namedExports: { scheduleSnapshot: async () => ({}) } });
mock.module(new URL("./assessment-models.ts", import.meta.url).href, { namedExports: { Assessment: {} } });
const { PATCH } = await import("../../app/api/campus/[resource]/route.ts");
const context = { params: Promise.resolve({ resource: "students" }) };
const body = {
  _id: "111111111111111111111111", studentId: "SYNTH", name: "Synthetic",
  email: "synthetic@example.invalid", status: "active",
};
const request = (extra) => new Request("http://localhost/api/campus/students", {
  method: "PATCH", body: JSON.stringify({ ...body, ...extra }),
});

test("enabling disabled student sign-in requires a replacement password", async () => {
  saved = null;
  assert.equal((await PATCH(request({ loginDisabled: false }), context)).status, 422);
  assert.equal(saved, null);
  assert.equal((await PATCH(request({ loginDisabled: false, password: "new-password" }), context)).status, 200);
  assert.equal(saved.loginDisabled, false);
  assert.equal(saved.password, "hashed");
  assert.equal((await PATCH(request({ name: "Edited" }), context)).status, 200);
  assert.equal(Object.hasOwn(saved, "loginDisabled"), false);
});
