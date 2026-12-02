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
let authorized, users, batch;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
class ObjectId { constructor(value) { this.value = value; } toString() { return this.value; } }
const batches = {
  insertOne: async data => { batch = { _id: new ObjectId("aaaaaaaaaaaaaaaaaaaaaaaa"), ...data }; return { insertedId: batch._id }; },
  findOne: async filter => batch && batch.status === filter.status ? batch : null,
  updateOne: async (filter, update) => {
    if (!batch || batch.status !== filter.status) return { modifiedCount: 0 };
    Object.assign(batch, update.$set);
    return { modifiedCount: 1 };
  },
};
mock.module("mongoose", { defaultExport: { Types: { ObjectId }, connection: {
  collection: name => name === "users" ? { find: () => ({ toArray: async () => users }) } : batches,
  transaction: callback => callback({}),
} } });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "bbbbbbbbbbbbbbbbbbbbbbbb" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, rateLimit: () => {},
  handler: fn => async (...args) => { try { return Response.json(await fn(...args)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); } },
} });
const route = await import("../../app/api/campus/grades/route.ts");
const request = (method, body) => new Request("http://localhost/api/campus/grades", {
  method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const csv = "studentId,courseCode,courseName,academicYear,semester,grade,mark\nS1,CS1,Intro,2026,1,A,";
const importBody = { csv, source: "Registrar export" };
const releaseBody = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", confirmed: true };
beforeEach(() => { authorized = true; users = [{ studentId: "S1" }]; batch = null; });

test("only admins may import validated records for active students as drafts", async () => {
  authorized = false;
  assert.equal((await route.POST(request("POST", importBody))).status, 403);
  authorized = true; users = [];
  assert.equal((await route.POST(request("POST", importBody))).status, 400);
  assert.equal(batch, null);
  users = [{ studentId: "S1" }];
  assert.equal((await route.POST(request("POST", importBody))).status, 200);
  assert.equal(batch.status, "draft");
  assert.equal(batch.rows[0].grade, "A");
  assert.equal(batch.releasedAt, undefined);
});

test("release requires explicit confirmation, active students and an unreleased draft", async () => {
  await route.POST(request("POST", importBody));
  assert.equal((await route.PATCH(request("PATCH", { ...releaseBody, confirmed: false }))).status, 422);
  users = [];
  assert.equal((await route.PATCH(request("PATCH", releaseBody))).status, 400);
  assert.equal(batch.status, "draft");
  users = [{ studentId: "S1" }];
  assert.equal((await route.PATCH(request("PATCH", releaseBody))).status, 200);
  assert.equal(batch.status, "released");
  assert.ok(batch.releasedAt instanceof Date);
  assert.equal((await route.PATCH(request("PATCH", releaseBody))).status, 409);
  assert.equal((await route.DELETE(request("DELETE", releaseBody))).status, 409);
});

test("discarded drafts cannot be released", async () => {
  await route.POST(request("POST", importBody));
  assert.equal((await route.DELETE(request("DELETE", releaseBody))).status, 200);
  assert.equal(batch.status, "discarded");
  assert.equal((await route.PATCH(request("PATCH", releaseBody))).status, 409);
});
