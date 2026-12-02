import assert from "node:assert/strict";
import { beforeEach, mock, test } from "node:test";
import { registerHooks } from "node:module";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith("@/")) {
    let url = new URL(`../../${specifier.slice(2)}.ts`, import.meta.url);
    if (!existsSync(fileURLToPath(url))) url = new URL(`../../${specifier.slice(2)}/index.ts`, import.meta.url);
    return nextResolve(url.href, context);
  }
  return nextResolve(specifier, context);
} });

let authorized, listing, companyVerified, audit;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
class ObjectId { constructor(value) { this.value = value; } toString() { return this.value; } }
const listings = {
  findOne: async filter => listing.status === filter.status && listing.reviewRevision === filter.reviewRevision ? { ...listing } : null,
  updateOne: async (filter, update) => {
    if (listing.status !== filter.status || listing.reviewRevision !== filter.reviewRevision) return { modifiedCount: 0 };
    Object.assign(listing, update.$set); listing.reviewRevision++; return { modifiedCount: 1 };
  },
};
mock.module("mongoose", { defaultExport: { Types: { ObjectId }, connection: {
  collection: name => name === "internships" ? listings : { insertOne: async value => { audit = value; } },
  transaction: callback => callback({}),
} } });
mock.module(new URL("./employers.ts", import.meta.url).href, { namedExports: {
  Company: { collection: { updateOne: async () => ({ matchedCount: companyVerified ? 1 : 0 }) } },
} });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "bbbbbbbbbbbbbbbbbbbbbbbb" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, readJson: request => request.json(),
  handler: fn => async (...args) => { try { return Response.json(await fn(...args)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); } },
} });
const route = await import("../../app/api/campus/opportunities/route.ts");
const request = body => new Request("http://localhost/api/campus/opportunities", {
  method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});
const id = "aaaaaaaaaaaaaaaaaaaaaaaa";
beforeEach(() => {
  authorized = true; companyVerified = true; audit = null;
  listing = { company: new ObjectId(id), status: "pending_review", reviewRevision: 1,
    applicationDeadline: new Date(Date.now() + 60_000), startDate: new Date(Date.now() + 120_000) };
});

test("approval requires admin, current revision, approved company and valid dates", async () => {
  const body = { id, revision: 1, action: "approve" };
  authorized = false; assert.equal((await route.PATCH(request(body))).status, 403);
  authorized = true; companyVerified = false; assert.equal((await route.PATCH(request(body))).status, 400);
  companyVerified = true; listing.applicationDeadline = new Date(Date.now() - 1);
  assert.equal((await route.PATCH(request(body))).status, 400);
  listing.applicationDeadline = new Date(Date.now() + 60_000);
  assert.equal((await route.PATCH(request({ ...body, revision: 2 }))).status, 409);
  assert.equal(listing.status, "pending_review");
  assert.equal((await route.PATCH(request(body))).status, 200);
  assert.equal(listing.status, "active");
  assert.equal(audit.reviewedRevision, 1);
  assert.equal((await route.PATCH(request(body))).status, 409);
});

test("rejection requires feedback and stale approvals cannot publish a resubmission", async () => {
  assert.equal((await route.PATCH(request({ id, revision: 1, action: "reject" }))).status, 400);
  assert.equal((await route.PATCH(request({ id, revision: 1, action: "reject", reason: "Clarify the role" }))).status, 200);
  assert.equal(listing.reviewReason, "Clarify the role");
  listing.status = "pending_review"; listing.reviewRevision++;
  assert.equal((await route.PATCH(request({ id, revision: 1, action: "approve" }))).status, 409);
  assert.equal(listing.status, "pending_review");
});
