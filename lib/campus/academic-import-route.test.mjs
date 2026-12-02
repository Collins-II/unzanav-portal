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
let authorized, users, writes, audit;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
class ObjectId { constructor(value) { this.value = value; } }
const collections = {
  academicrecords: {
    createIndex: async () => {},
    bulkWrite: async operations => { writes = operations; },
  },
  users: { find: () => ({ toArray: async () => users }) },
  academicimportaudits: { insertOne: async data => { audit = data; } },
};
mock.module("mongoose", { defaultExport: { Types: { ObjectId }, connection: {
  collection: name => collections[name],
  transaction: callback => callback({}),
} } });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "abcdefabcdefabcdefabcdef" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, rateLimit: () => {},
  handler: fn => async (...args) => { try { return Response.json(await fn(...args)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); } },
} });
const { POST } = await import("../../app/api/campus/academic-import/route.ts");
const post = body => POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
const valid = { csv: "studentId,cumulativeAverage\nS1,3.5", source: "Registrar export 1", confirmed: true };

beforeEach(() => { authorized = true; users = [{ studentId: "S1" }]; writes = null; audit = null; });

test("academic import requires an administrator, explicit verification, and active matching students", async () => {
  authorized = false;
  assert.equal((await post(valid)).status, 403);
  authorized = true;
  assert.equal((await post({ ...valid, confirmed: false })).status, 422);
  users = [];
  assert.equal((await post(valid)).status, 400);
  assert.equal(writes, null);
  assert.equal(audit, null);
});

test("verified records and audit are saved together without changing visibility preferences", async () => {
  const response = await post(valid);
  assert.equal(response.status, 200);
  assert.equal((await response.json()).imported, 1);
  assert.equal(writes[0].updateOne.update.$set.cumulativeAverage, 3.5);
  assert.ok(writes[0].updateOne.update.$set.verificationDate instanceof Date);
  assert.equal(writes[0].updateOne.update.$set.useAcademicForMatching, undefined);
  assert.deepEqual(audit.studentIds, ["S1"]);
  assert.equal(audit.source, valid.source);
});
