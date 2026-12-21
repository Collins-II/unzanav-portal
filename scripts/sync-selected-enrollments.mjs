import assert from "node:assert/strict";
import { setServers } from "node:dns/promises";
import mongoose from "mongoose";

assert.equal(
  process.env.RUN_SELECTED_ENROLLMENT_SYNC,
  "1",
  "Set RUN_SELECTED_ENROLLMENT_SYNC=1 to explicitly synchronize selected courses into the active term.",
);
assert.ok(process.env.MONGODB_URL, "MONGODB_URL is required.");

if (process.env.DNS_SERVERS) {
  setServers(process.env.DNS_SERVERS.split(",").map((server) => server.trim()).filter(Boolean));
}

try {
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  const studentsCollection = db.collection("users");
  const enrollmentsCollection = db.collection("courseenrollments");
  const termsCollection = db.collection("academicterms");

  const students = await studentsCollection.find({ role: "student" })
    .project({ _id: 1, mainCourse: 1, electiveCourses: 1, status: 1 }).toArray();
  const today = new Date().toISOString().slice(0, 10);
  const terms = await termsCollection.find({}).sort({ startsOn: 1 }).toArray();
  const term = terms.find((item) => item.startsOn <= today && item.endsOn >= today)
    ?? terms.find((item) => item.startsOn > today)
    ?? terms.at(-1);
  assert.ok(term, "Create an academic term before synchronizing enrollments.");

  const existing = await enrollmentsCollection.find({
    academicYear: term.academicYear,
    semester: term.semester,
  }).project({ student: 1, course: 1 }).toArray();
  const enrolled = new Set(existing.map((row) => `${row.student}:${row.course}`));
  const additions = [];
  let incomplete = 0;
  for (const student of students) {
    const selected = [...new Set([student.mainCourse, ...(student.electiveCourses ?? [])]
      .filter(Boolean).map(String))];
    if (!selected.length) {
      if (student.status === "active") incomplete++;
      continue;
    }
    for (const course of selected) {
      const key = `${student._id}:${course}`;
      if (!enrolled.has(key)) {
        additions.push({
          insertOne: {
            document: {
              student: new mongoose.Types.ObjectId(String(student._id)),
              course: new mongoose.Types.ObjectId(course),
              academicYear: term.academicYear,
              semester: term.semester,
              carryOver: false,
              createdAt: new Date(),
              updatedAt: new Date(),
            },
          },
        });
      }
    }
  }

  if (additions.length) await enrollmentsCollection.bulkWrite(additions, { ordered: true });
  console.log(JSON.stringify({
    term: `${term.academicYear}/${term.semester}`,
    students: students.length,
    addedEnrollments: additions.length,
    activeStudentsWithoutSelection: incomplete,
  }, null, 2));
} finally {
  await mongoose.disconnect();
}
