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
let authorized, approved, record, companyQuery;
class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
class ObjectId { constructor(value) { this.value = value; } toString() { return this.value; } }
const collection = {
  insertOne: async value => { record = value; return { insertedId: "created" }; },
  updateOne: async (filter, update) => {
    if (!record || record.kind !== filter.kind || record.revision !== filter.revision) return { matchedCount: 0 };
    Object.assign(record, update.$set); record.revision++; return { matchedCount: 1 };
  },
};
mock.module("mongoose", { defaultExport: { Types: { ObjectId }, connection: { collection: () => collection } } });
mock.module(new URL("./employers.ts", import.meta.url).href, { namedExports: { Company: {
  exists: async query => { companyQuery = query; return !query.verified || approved; },
} } });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); return { id: "bbbbbbbbbbbbbbbbbbbbbbbb" }; },
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  HttpError, readJson: request => request.json(),
  handler: fn => async (...args) => { try { return Response.json(await fn(...args)); } catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); } },
} });
const route = await import("../../app/api/campus/content/route.ts");
const request = (method, body) => new Request("http://localhost/api/campus/content", { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const opportunity = { kind: "graduate", title: "Graduate scheme", description: "Details", status: "published", organization: "Partner", eligibility: "See provider", url: "https://example.org/apply", deadline: "2027-01-01T10:00:00.000Z" };
const sponsorship = { kind: "sponsorship", title: "Campus support", description: "Wayfinding", status: "published", company: "aaaaaaaaaaaaaaaaaaaaaaaa", placement: "wayfinding", startsAt: "2026-01-01T10:00:00.000Z", endsAt: "2027-01-01T10:00:00.000Z" };
beforeEach(() => { authorized = true; approved = true; record = null; companyQuery = null; });

test("only admins may publish resources, with secure external links", async () => {
  const resource = { kind: "resource", title: "Notes", description: "Details", status: "published", courseCode: "CS101", courseName: "Computing", url: "https://example.org/notes" };
  authorized = false;
  assert.equal((await route.POST(request("POST", resource))).status, 403);
  authorized = true;
  for (const url of ["javascript:alert(1)", "http://example.org", "https://user:pass@example.org"]) {
    assert.equal((await route.POST(request("POST", { ...resource, url }))).status, 422);
  }
  assert.equal(record, null);
  assert.equal((await route.POST(request("POST", resource))).status, 200);
  assert.equal(record.status, "published");
  assert.equal(String(record.createdBy), "bbbbbbbbbbbbbbbbbbbbbbbb");
});

test("legacy graduate and bursary listings cannot be published or edited", async () => {
  for (const kind of ["graduate", "bursary"]) {
    const content = { ...opportunity, kind };
    assert.equal((await route.POST(request("POST", content))).status, 422);
    assert.equal((await route.PATCH(request("PATCH", { id: "aaaaaaaaaaaaaaaaaaaaaaaa", revision: 1, content }))).status, 422);
  }
  assert.equal(record, null);
});
test("resources are course-organized and stale edits are rejected", async () => {
  const resource = { kind: "resource", title: "Revision", description: "Notes", status: "draft", courseCode: " cs101 ", courseName: "Computing", url: "https://example.org/notes" };
  assert.equal((await route.POST(request("POST", resource))).status, 200);
  assert.equal(record.courseCode, "CS101");
  const body = { id: "aaaaaaaaaaaaaaaaaaaaaaaa", revision: 1, content: { ...resource, status: "published" } };
  assert.equal((await route.PATCH(request("PATCH", body))).status, 200);
  assert.equal(record.status, "published");
  assert.equal((await route.PATCH(request("PATCH", body))).status, 409);
});

test("sponsorships require ordered times and an approved company to publish", async () => {
  assert.equal((await route.POST(request("POST", { ...sponsorship, endsAt: sponsorship.startsAt }))).status, 422);
  approved = false;
  assert.equal((await route.POST(request("POST", sponsorship))).status, 400);
  assert.equal(companyQuery.verified, true);
  approved = true;
  assert.equal((await route.POST(request("POST", sponsorship))).status, 200);
  assert.ok(record.startsAt instanceof Date);
  approved = false;
  assert.equal((await route.PATCH(request("PATCH", { id: "aaaaaaaaaaaaaaaaaaaaaaaa", revision: 1, content: { ...sponsorship, status: "archived" } }))).status, 200);
  assert.equal(record.status, "archived");
});
