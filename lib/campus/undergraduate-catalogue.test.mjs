import assert from "node:assert/strict";
import test from "node:test";
import { programmeCode, undergraduateSchools } from "./undergraduate-catalogue.mjs";

test("undergraduate catalogue contains all 12 schools and 111 advert programmes by school", () => {
  assert.deepEqual(undergraduateSchools.map(({ code }) => code), [
    "AGRI", "EDUC", "ENG", "HEALTH", "HSS", "LAW", "MED", "NURS", "MINES", "NAS", "PH", "VET",
  ]);
  assert.deepEqual(undergraduateSchools.map(({ programmes }) => programmes.length), [
    8, 27, 5, 4, 28, 1, 1, 7, 5, 20, 4, 1,
  ]);
  assert.equal(undergraduateSchools.reduce((total, school) => total + school.programmes.length, 0), 111);
});

test("every catalogue entry has a unique valid stable programme code", () => {
  const entries = undergraduateSchools.flatMap((school) =>
    school.programmes.map((name) => ({ school, name, code: programmeCode(school.code, name) })),
  );
  const codes = entries.map(({ code }) => code);

  assert.equal(new Set(codes).size, entries.length);
  for (const { code } of entries) {
    assert.ok(code.length <= 30);
    assert.match(code, /^[A-Z0-9-]+$/);
  }
  for (const { school, name, code } of entries) {
    assert.equal(programmeCode(school.code, name), code);
  }
});
