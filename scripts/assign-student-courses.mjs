import assert from "node:assert/strict";
import { setServers } from "node:dns/promises";
import mongoose from "mongoose";

assert.equal(
  process.env.RUN_STUDENT_COURSE_ASSIGNMENT,
  "1",
  "Set RUN_STUDENT_COURSE_ASSIGNMENT=1 to explicitly assign student courses.",
);
assert.ok(process.env.MONGODB_URL, "MONGODB_URL is required.");

try {
  if (process.env.DNS_SERVERS) {
    setServers(process.env.DNS_SERVERS.split(",").map((server) => server.trim()).filter(Boolean));
  }
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 15000 });
  const db = mongoose.connection.db;
  const programmesCollection = db.collection("programmes");
  const coursesCollection = db.collection("courses");
  const studentsCollection = db.collection("users");
  const enrollmentsCollection = db.collection("courseenrollments");
  const termsCollection = db.collection("academicterms");

  const result = await mongoose.connection.transaction(async (session) => {
    const [programmes, courses, students, terms] = await Promise.all([
      programmesCollection.find({}, { session }).sort({ code: 1 }).toArray(),
      coursesCollection.find({}, { session }).sort({ code: 1 }).toArray(),
      studentsCollection.find({ role: "student" }, { session }).toArray(),
      termsCollection.find({}, { session }).sort({ startsOn: -1 }).toArray(),
    ]);
    const today = new Date().toISOString().slice(0, 10);
    const term = terms.find((item) => item.endsOn >= today) ?? terms[0];
    const courseByCode = new Map(courses.map((course) => [course.code, course]));
    const courseById = new Map(courses.map((course) => [String(course._id), course]));
    const coursesByDepartment = new Map();
    for (const course of courses) {
      const key = String(course.department);
      if (!coursesByDepartment.has(key)) coursesByDepartment.set(key, []);
      coursesByDepartment.get(key).push(course);
    }

    const programmePool = new Map();
    const programmeUpdates = [];
    for (const programme of programmes) {
      const mainCourse = courseByCode.get(programme.code);
      if (!mainCourse) continue;
      const existing = (programme.courses ?? []).map(String);
      const sameSchool = (coursesByDepartment.get(String(programme.department)) ?? []).map((course) => String(course._id));
      const fallback = courses.map((course) => String(course._id));
      const next = [...new Set([String(mainCourse._id), ...sameSchool, ...fallback])].slice(0, 5);
      const merged = [...new Set([...existing, ...next])];
      programmePool.set(programme.code, {
        mainCourse: mainCourse._id,
        courses: merged.map((id) => courseById.get(id)._id),
      });
      if (merged.length !== existing.length || merged.some((id) => !existing.includes(id))) {
        programmeUpdates.push({
          updateOne: {
            filter: { _id: programme._id },
            update: { $set: { courses: merged.map((id) => new mongoose.Types.ObjectId(id)) } },
          },
        });
      }
    }
    if (programmeUpdates.length) await programmesCollection.bulkWrite(programmeUpdates, { session });

    const studentUpdates = [];
    let preserved = 0;
    let unassignedProgramme = 0;
    for (const student of students) {
      const pool = programmePool.get(student.program);
      if (!pool) {
        unassignedProgramme++;
        continue;
      }
      const validCourses = new Set(pool.courses.map(String));
      const currentMain = student.mainCourse ? String(student.mainCourse) : "";
      const currentElectives = [...new Set((student.electiveCourses ?? []).map(String))]
        .filter((id) => validCourses.has(id) && id !== currentMain);
      if (validCourses.has(currentMain) && currentElectives.length >= 4) {
        preserved++;
        continue;
      }
      const mainCourse = validCourses.has(currentMain) ? student.mainCourse : pool.mainCourse;
      const electives = [...currentElectives, ...pool.courses.map(String)]
        .filter((id, index, all) => id !== String(mainCourse) && all.indexOf(id) === index)
        .slice(0, 4)
        .map((id) => new mongoose.Types.ObjectId(id));
      studentUpdates.push({
        updateOne: {
          filter: { _id: student._id, role: "student" },
          update: { $set: { mainCourse, electiveCourses: electives } },
        },
      });
    }
    if (studentUpdates.length) await studentsCollection.bulkWrite(studentUpdates, { session });
    let addedEnrollments = 0;
    if (term) {
      const enrollmentWrites = [];
      for (const student of students) {
        const pool = programmePool.get(student.program);
        if (!pool) continue;
        for (const course of [pool.mainCourse, ...pool.courses.map(String).filter((id) => id !== String(pool.mainCourse)).slice(0, 4)]) {
          enrollmentWrites.push({
            updateOne: {
              filter: { student: student._id, course, academicYear: term.academicYear, semester: term.semester },
              update: {
                $setOnInsert: {
                  student: student._id, course, academicYear: term.academicYear, semester: term.semester,
                  carryOver: false, createdAt: new Date(), updatedAt: new Date(),
                },
              },
              upsert: true,
            },
          });
        }
      }
      if (enrollmentWrites.length) {
        const enrollmentResult = await enrollmentsCollection.bulkWrite(enrollmentWrites, { session });
        addedEnrollments = enrollmentResult.upsertedCount;
      }
    }
    return {
      programmes: programmes.length,
      expandedProgrammes: programmeUpdates.length,
      students: students.length,
      assignedStudents: studentUpdates.length,
      preservedStudents: preserved,
      skippedWithoutProgramme: unassignedProgramme,
      enrollmentTerm: term ? `${term.academicYear}/${term.semester}` : null,
      addedEnrollments,
    };
  });

  console.log("Student course assignment completed:", result);
  console.log("Assignments prefer same-school courses and use existing university catalogue courses where a school has fewer than five.");
  console.log("Review generated electives against the official curriculum before publishing academic requirements.");
} finally {
  await mongoose.disconnect();
}
