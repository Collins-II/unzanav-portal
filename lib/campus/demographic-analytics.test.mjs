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
let requiredRole;
let pipeline;
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: { requireStaff: async role => { requiredRole = role; } } });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: { handler: fn => fn } });
const { default: mongoose } = await import("mongoose");
mock.method(mongoose, "model", () => ({ aggregate: async stages => { pipeline = stages; return [{ _id: "18-24", count: 29 }]; } }));
const { GET } = await import("../../app/api/campus/demographic-analytics/route.ts");

test("analytics is admin-only and excludes expired, inactive and small groups", async () => {
  const result = await GET();
  assert.equal(requiredRole, "admin");
  assert.ok(pipeline[0].$match.expiresAt.$gt instanceof Date);
  assert.deepEqual(pipeline[2].$match.account.$elemMatch, { role: "student", status: "active" });
  assert.equal(pipeline[4].$match.count.$gte, 10);
  assert.deepEqual(result.groups, [{ ageBand: "18-24", countRange: "20-29" }]);
});
