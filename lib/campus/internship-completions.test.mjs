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

let authorized, matched, update;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
class ObjectId { constructor(value) { this.value = value; } }
mock.module("mongoose", { defaultExport: { Types: { ObjectId }, connection: { collection: () => ({
  updateOne: async (filter, changes) => { update = { filter, changes }; return { matchedCount: matched }; },
}) } } });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "abcdefabcdefabcdefabcdef" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, readJson: request => request.json(),
  handler: fn => async (...args) => { try { return Response.json(await fn(...args)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); } },
} });
const { POST, PATCH } = await import("../../app/api/campus/internship-completions/route.ts");
const post = body => POST(new Request("http://localhost/api", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));

beforeEach(() => { authorized = true; matched = 1; update = null; });

test("only administrators may record explicit confirmation on an eligible unconfirmed application", async () => {
  const body = { applicationId: "0123456789abcdef01234567", confirmed: true };
  authorized = false;
  assert.equal((await post(body)).status, 403);
  assert.equal(update, null);
  authorized = true;
  assert.equal((await post({ ...body, confirmed: false })).status, 422);
  assert.equal(update, null);
  assert.equal((await post(body)).status, 200);
  assert.deepEqual(update.filter.status.$in, ["offer_accepted", "accepted"]);
  assert.deepEqual(update.filter.completionVerifiedAt, { $exists: false });
  assert.equal(update.changes.$set.completionVerifiedBy.value, "abcdefabcdefabcdefabcdef");
  matched = 0;
  assert.equal((await post(body)).status, 409);
});

test("revocation requires an administrator, an explicit confirmation and a reason", async () => {
  const body = { applicationId: "0123456789abcdef01234567", confirmed: true, reason: "Incorrect completion evidence" };
  const patch = value => PATCH(new Request("http://localhost/api", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(value) }));
  authorized = false;
  assert.equal((await patch(body)).status, 403);
  assert.equal(update, null);
  authorized = true;
  assert.equal((await patch({ ...body, reason: "bad" })).status, 422);
  assert.equal((await patch(body)).status, 200);
  assert.deepEqual(update.filter.completionVerifiedAt, { $type: "date" });
  const audit = update.changes[0].$set.completionRevocations.$concatArrays[1][0];
  assert.equal(audit.reason.$literal, body.reason);
  assert.equal(audit.verifiedAt, "$completionVerifiedAt");
  assert.deepEqual(update.changes[1].$unset, ["completionVerifiedAt", "completionVerifiedBy"]);
  matched = 0;
  assert.equal((await patch(body)).status, 409);
});
