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
const companyId = "000000000000000000000001";
const accountId = "000000000000000000000002";
let authorized;
let approved;
let created;
let updated;
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}
mock.module(new URL("../server/auth.ts", import.meta.url).href, {
  namedExports: {
    requireStaff: async role => { assert.equal(role, "admin"); if (!authorized) throw new HttpError(403, "Forbidden"); },
    hashPassword: async password => `hashed:${password}`,
  },
});
mock.module(new URL("../server/http.ts", import.meta.url).href, {
  namedExports: {
    HttpError,
    readJson: request => request.json(),
    handler: fn => async (...args) => {
      try { return Response.json(await fn(...args)); }
      catch (error) { return Response.json({ error: error.message }, { status: error.status ?? 422 }); }
    },
  },
});
mock.module(new URL("./employers.ts", import.meta.url).href, {
  namedExports: {
    Company: { exists: async filter => filter._id === companyId && (!filter.verified || approved) },
    Employer: {
      create: async data => { created = data; return { _id: accountId }; },
      updateOne: async (filter, update) => { updated = { filter, update }; return { matchedCount: 1 }; },
    },
  },
});
const api = await import("../../app/api/campus/employers/route.ts");
const request = (method, body) => new Request("http://localhost/api/campus/employers", {
  method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
});

beforeEach(() => { authorized = true; approved = true; created = undefined; updated = undefined; });

test("only administrators can create employer accounts and only for approved companies", async () => {
  const body = { type: "employer", name: "Employer", email: "EMPLOYER@example.com", password: "a-secure-password", company: companyId };
  authorized = false;
  assert.equal((await api.POST(request("POST", body))).status, 403);
  assert.equal(created, undefined);
  authorized = true;
  approved = false;
  assert.equal((await api.POST(request("POST", body))).status, 422);
  approved = true;
  assert.equal((await api.POST(request("POST", body))).status, 200);
  assert.equal(created.email, "employer@example.com");
  assert.equal(created.passwordHash, "hashed:a-secure-password");
  assert.equal(created.company, companyId);
});

test("account updates revoke sessions and revoked companies can still be deactivated", async () => {
  approved = false;
  const body = { id: accountId, company: companyId, active: false, password: "a-secure-password" };
  assert.equal((await api.PATCH(request("PATCH", body))).status, 200);
  assert.deepEqual(updated.update.$inc, { sessionVersion: 1 });
  assert.equal(updated.update.$set.active, false);
  assert.equal(updated.update.$set.passwordHash, "hashed:a-secure-password");
  assert.equal((await api.PATCH(request("PATCH", { ...body, active: true }))).status, 422);
});
