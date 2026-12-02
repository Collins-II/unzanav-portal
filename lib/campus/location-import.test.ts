import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { locationImportSchema, planLocationImport } from "./location-import.ts";

const row = { code: "osm-n-1", name: "Library", building: "Library", spaceType: "library", latitude: -15.392133, longitude: 28.328737, isAvailable: true };
const payload = { campusId: "main", file: { source: "Test", locations: [row] } };

test("location import checks the selected campus and duplicate codes", () => {
  const parsed = locationImportSchema.parse(payload);
  assert.equal(parsed.file.locations[0].code, "OSM-N-1");
  assert.equal(locationImportSchema.safeParse({ ...payload, campusId: "ridgeway" }).success, false);
  assert.equal(locationImportSchema.safeParse({ ...payload, file: { ...payload.file, locations: [row, { ...row, code: "OSM-N-1" }] } }).success, false);
  assert.equal(locationImportSchema.safeParse({ ...payload, file: { ...payload.file, locations: [{ ...row, latitude: -15.5 }] } }).success, false);
});

test("location import skips existing codes and matching names without updating them", () => {
  const rows = locationImportSchema.parse({ ...payload, file: { ...payload.file, locations: [
    row,
    { ...row, code: "second", name: "Clinic" },
    { ...row, code: "third", name: "New location" },
  ] } }).file.locations;
  const plan = planLocationImport("main", rows, [
    { code: "OTHER", name: "  library  ", latitude: row.latitude, longitude: row.longitude },
    { code: "SECOND", name: "Different", latitude: row.latitude, longitude: row.longitude },
    { code: "RIDGE", name: "New location", latitude: -15.4280748, longitude: 28.3096636 },
  ]);
  assert.deepEqual(plan.create.map((location) => location.code), ["THIRD"]);
  assert.deepEqual(plan.skipped.map((location) => location.code), ["OSM-N-1", "SECOND"]);
  assert.equal(planLocationImport("main", rows, [{ code: "LEGACY", name: "New location" }]).create.length, 2);
  assert.equal(planLocationImport("main", rows, [{ code: "RIDGE", name: "New location", location: { coordinates: [28.3096636, -15.4280748] } }]).create.length, 3);
});

test("the bundled campus map file satisfies the import contract", () => {
  const file: unknown = JSON.parse(readFileSync(new URL("../../public/great-east-campus-locations.json", import.meta.url), "utf8"));
  const result = locationImportSchema.safeParse({ campusId: "main", file });
  assert.equal(result.success, true, result.success ? "" : result.error.message);
});
