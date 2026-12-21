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
const query = (rows) => ({ select() { return this; }, sort() { return this; }, lean: async () => rows });
mock.module(new URL("./models.ts", import.meta.url).href, { namedExports: {
  Room: { find: () => query([{ code: "R" }]) },
  Course: { find: () => query([{ code: "C" }]) },
  Programme: { find: () => query([{ code: "P" }]) },
  Student: { find: () => { throw new Error("Unneeded student query"); } },
  Announcement: {}, Booking: {}, Department: {}, Timetable: {},
} });
mock.module(new URL("../server/auth.ts", import.meta.url).href, { namedExports: {
  requireStaff: async () => ({ role: "admin" }),
} });
mock.module(new URL("../server/http.ts", import.meta.url).href, { namedExports: {
  handler: (fn) => async (...args) => Response.json(await fn(...args)),
} });
const { GET } = await import("../../app/api/campus/route.ts");
test("assessment reference view omits student and timetable queries", async () => {
  const response = await GET(new Request("http://localhost/api/campus?view=assessment"));
  const result = await response.json();
  assert.deepEqual(Object.keys(result).sort(), ["staff", "rooms", "courses", "programmes"].sort());
  assert.equal(result.courses[0].code, "C");
});
