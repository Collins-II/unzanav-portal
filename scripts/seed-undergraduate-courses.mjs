import assert from "node:assert/strict";
import { setServers } from "node:dns/promises";
import mongoose from "mongoose";
import { programmeCode, undergraduateSchools } from "../lib/campus/undergraduate-catalogue.mjs";

assert.equal(
  process.env.RUN_UNDERGRADUATE_COURSES_SEED,
  "1",
  "Set RUN_UNDERGRADUATE_COURSES_SEED=1 to explicitly seed programme-level course entries.",
);
assert.ok(process.env.MONGODB_URL, "MONGODB_URL is required.");

const entries = undergraduateSchools.flatMap((school) =>
  school.programmes.map((title) => ({ school, title, code: programmeCode(school.code, title) })),
);

try {
  if (process.env.DNS_SERVERS) {
    setServers(process.env.DNS_SERVERS.split(",").map((server) => server.trim()).filter(Boolean));
  }
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 15000 });
  const departments = mongoose.connection.collection("departments");
  const programmes = mongoose.connection.collection("programmes");
  const courses = mongoose.connection.collection("courses");

  const result = await mongoose.connection.transaction(async (session) => {
    const schoolNames = undergraduateSchools.map((school) => school.name);
    const schoolCodes = undergraduateSchools.map((school) => school.code);
    const departmentsFound = await departments.find({
      $or: [{ code: { $in: schoolCodes } }, { name: { $in: schoolNames } }],
    }, { session }).toArray();
    const departmentByCode = new Map();

    for (const school of undergraduateSchools) {
      const byCode = departmentsFound.filter((row) => row.code === school.code);
      const byName = departmentsFound.filter((row) => row.name === school.name);
      if (byCode.length > 1 || byName.length > 1 || (byCode[0] && byCode[0].name !== school.name)) {
        throw new Error(`School records conflict for ${school.name}.`);
      }
      if (byCode[0] && byName[0] && String(byCode[0]._id) !== String(byName[0]._id)) {
        throw new Error(`Multiple school records match ${school.name}.`);
      }
      const department = byCode[0] || byName[0];
      if (!department) throw new Error(`Add ${school.name} before seeding its courses.`);
      departmentByCode.set(school.code, department);
    }

    const rows = entries.map((entry) => ({
      ...entry,
      department: departmentByCode.get(entry.school.code),
    }));
    const codes = rows.map((row) => row.code);
    const names = rows.map((row) => row.title);
    const departmentIds = rows.map((row) => row.department._id);
    const programmeRows = await programmes.find({ code: { $in: codes } }, { session }).toArray();
    const programmeByCode = new Map(programmeRows.map((row) => [row.code, row]));

    for (const row of rows) {
      const programme = programmeByCode.get(row.code);
      if (!programme || programme.name !== row.title || String(programme.department) !== String(row.department._id)) {
        throw new Error(`Study programme ${row.title} is missing or assigned to a different school.`);
      }
      row.programmeId = programme._id;
    }

    const existingCourses = await courses.find({
      $or: [
        { code: { $in: codes } },
        { title: { $in: names }, department: { $in: departmentIds } },
      ],
    }, { session }).toArray();
    const inserts = [];
    const courseByEntryCode = new Map();
    let existing = 0;
    const now = new Date();

    for (const row of rows) {
      const byCode = existingCourses.filter((course) => course.code === row.code);
      const byTitle = existingCourses.filter((course) =>
        course.title === row.title && String(course.department) === String(row.department._id),
      );
      if (byCode.length > 1 || byTitle.length > 1) {
        throw new Error(`Multiple course records match ${row.title} under ${row.school.name}.`);
      }
      if (byCode[0] && (byCode[0].title !== row.title || String(byCode[0].department) !== String(row.department._id))) {
        throw new Error(`Course code ${row.code} already belongs to a different course.`);
      }
      if (byCode[0] && byTitle[0] && String(byCode[0]._id) !== String(byTitle[0]._id)) {
        throw new Error(`Multiple course records match ${row.title} under ${row.school.name}.`);
      }
      const match = byCode[0] || byTitle[0];
      if (match) {
        existing++;
        courseByEntryCode.set(row.code, match._id);
      }
      else {
        const course = {
          _id: new mongoose.Types.ObjectId(),
          code: row.code,
          title: row.title,
          department: row.department._id,
          createdAt: now,
          updatedAt: now,
        };
        inserts.push(course);
        courseByEntryCode.set(row.code, course._id);
      }
    }

    if (inserts.length) await courses.insertMany(inserts, { session });
    let linkedProgrammes = 0;
    for (const row of rows) {
      const courseId = courseByEntryCode.get(row.code);
      const result = await programmes.updateOne(
        { _id: row.programmeId, courses: { $ne: courseId } },
        { $addToSet: { courses: courseId }, $set: { updatedAt: now } },
        { session },
      );
      linkedProgrammes += result.modifiedCount;
    }
    const users = mongoose.connection.collection("users");
    const missingMainCourse = await users.updateMany(
      { role: "student", mainCourse: { $exists: false } },
      { $set: { mainCourse: null } },
      { session },
    );
    const missingElectives = await users.updateMany(
      { role: "student", electiveCourses: { $exists: false } },
      { $set: { electiveCourses: [] } },
      { session },
    );
    return {
      createdCourses: inserts.length, existingCourses: existing, linkedProgrammes,
      normalizedStudentFields: missingMainCourse.modifiedCount + missingElectives.modifiedCount,
      schools: schoolCodes.length, programmes: rows.length,
    };
  });

  console.log("Programme-level course seed completed:", result);
  console.log("Each Course mirrors its Study Programme and is linked to the same School and programme; no curriculum modules were inferred.");
  console.log("Existing students receive null/empty course-selection fields without inventing academic selections.");
  console.log("Existing course records were preserved.");
} finally {
  await mongoose.disconnect();
}
