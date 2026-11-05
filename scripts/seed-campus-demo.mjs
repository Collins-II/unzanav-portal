import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { writeFile, unlink } from "node:fs/promises";
import path from "node:path";
import { setServers } from "node:dns/promises";
import mongoose from "mongoose";
import bcrypt from "bcryptjs";
import { campusFor } from "../lib/campus/geography.ts";

assert.equal(process.env.RUN_CAMPUS_DEMO_SEED, "1", "Set RUN_CAMPUS_DEMO_SEED=1 to explicitly create demonstration accounts.");
assert.ok(process.env.DEMO_CREDENTIALS_FILE, "Set DEMO_CREDENTIALS_FILE to a private absolute path outside both source projects.");
const output = path.resolve(process.env.DEMO_CREDENTIALS_FILE);
const projects = [process.cwd(), path.resolve(process.cwd(), "..", "unzanav")];
assert.ok(path.isAbsolute(process.env.DEMO_CREDENTIALS_FILE) && !projects.some((root) => {
  const relative = path.relative(root, output);
  return relative === "" || (!relative.startsWith(`..${path.sep}`) && !path.isAbsolute(relative));
}), "Credential output must be outside source projects.");
if (process.env.DNS_SERVERS) setServers(process.env.DNS_SERVERS.split(",").map((value) => value.trim()).filter(Boolean));
const departments = [
  { code: "DEMO-CS", name: "DEMO - Computing" },
  { code: "DEMO-MATH", name: "DEMO - Mathematics" },
  { code: "DEMO-HEALTH", name: "DEMO - Health Sciences" },
];
const courseTitles = [
  ["Introduction to Programming", "Data Structures"],
  ["Calculus Fundamentals", "Linear Algebra"],
  ["Foundations of Public Health", "Human Biology"],
];
const students = await Promise.all(Array.from({ length: 6 }, async (_, index) => {
  const password = randomBytes(20).toString("base64url");
  return {
    studentId: `DEMO2026${String(index + 1).padStart(3, "0")}`, name: `DEMO Student ${String(index + 1).padStart(2, "0")}`,
    email: `demo-student-${index + 1}@example.invalid`, department: departments[Math.floor(index / 2)].code,
    program: "DEMO - Training programme", year: "1", phone: "", password,
    passwordHash: await bcrypt.hash(password, 12),
  };
}));
let wrote = false, committed = false;
try {
  await mongoose.connect(process.env.MONGODB_URL, { serverSelectionTimeoutMS: 15000 });
  // Save generated credentials privately before committing new active accounts; never print them.
  await writeFile(output, JSON.stringify({ warning: "LOCAL DEMO CREDENTIALS - DO NOT COMMIT OR SHARE. Reset or deactivate these accounts after testing.", createdAt: new Date().toISOString(), accounts: students.map((student) => ({ studentId: student.studentId, email: student.email, name: student.name, password: student.password, status: "provisional" })) }, null, 2), { flag: "wx", mode: 0o600 });
  wrote = true;
  const locks = mongoose.connection.collection("campusschedulelocks");
  const lockId = new mongoose.Types.ObjectId("000000000000000000000001");
  await locks.updateOne({ _id: lockId }, { $setOnInsert: { version: 0 } }, { upsert: true });
  const result = await mongoose.connection.transaction(async (session) => {
    await locks.updateOne({ _id: lockId }, { $inc: { version: 1 } }, { session });
    const counts = { departments: 0, courses: 0, students: 0 };
    const accounts = [];
    for (let index = 0; index < departments.length; index++) {
      const department = departments[index];
      let record = await mongoose.connection.collection("departments").findOne({ code: department.code }, { session });
      if (record) assert.equal(record.name, department.name, "Existing department is not the expected demo record; refusing to overwrite.");
      else {
        record = { _id: new mongoose.Types.ObjectId(), ...department, createdAt: new Date(), updatedAt: new Date() };
        await mongoose.connection.collection("departments").insertOne(record, { session }); counts.departments++;
      }
      for (let courseIndex = 0; courseIndex < 2; courseIndex++) {
        const code = `${department.code}-${101 + courseIndex}`;
        const course = { code, title: `DEMO - ${courseTitles[index][courseIndex]}`, department: record._id };
        const existing = await mongoose.connection.collection("courses").findOne({ code }, { session });
        if (existing) assert.ok(existing.title === course.title && String(existing.department) === String(record._id), "Existing course is not the expected demo record; refusing to overwrite.");
        else { await mongoose.connection.collection("courses").insertOne({ ...course, createdAt: new Date(), updatedAt: new Date() }, { session }); counts.courses++; }
      }
    }
    for (const student of students) {
      const existing = await mongoose.connection.collection("users").findOne({ $or: [{ studentId: student.studentId }, { email: student.email }] }, { session });
      if (existing) {
        assert.ok(existing.studentId === student.studentId && existing.email === student.email && existing.name.startsWith("DEMO ") && existing.role === "student", "Student identity collides with an existing non-demo account; refusing to overwrite.");
        accounts.push({ studentId: student.studentId, status: "existing - password unchanged; use original credential file" });
      } else {
        const { passwordHash, password, ...record } = student;
        await mongoose.connection.collection("users").insertOne({ ...record, password: passwordHash, role: "student", status: "active", passwordSetupRequired: false, failedLogins: 0, preferences: {}, createdAt: new Date(), updatedAt: new Date() }, { session });
        accounts.push({ studentId: student.studentId, email: student.email, name: student.name, password, status: "active" }); counts.students++;
      }
    }
    return { counts, accounts };
  });
  committed = true;
  await writeFile(output, JSON.stringify({ warning: "LOCAL DEMO CREDENTIALS - DO NOT COMMIT OR SHARE. Reset or deactivate after testing.", createdAt: new Date().toISOString(), ...result }, null, 2), { mode: 0o600 });
  const rooms = await mongoose.connection.collection("rooms").find({ isAvailable: { $ne: false }, spaceType: { $in: ["lecture_room", "laboratory", "seminar_room"] } }).toArray();
  const inventory = { main: 0, ridgeway: 0, unverified: 0 };
  for (const room of rooms) {
    const point = { latitude: room.latitude ?? room.location?.coordinates?.[1], longitude: room.longitude ?? room.location?.coordinates?.[0] };
    const campus = campusFor(point);
    if (campus && room.capacity > 0) inventory[campus.id]++;
    else inventory.unverified++;
  }
  console.log("Demo records created:", result.counts);
  console.log("Available mapped teaching-room counts:", inventory);
  console.log("No rooms or existing accounts were changed. Credentials saved outside source projects.");
} catch (error) {
  if (wrote && !committed) await unlink(output);
  if (committed) console.error("Database seed committed; provisional credentials remain at the chosen path. Resolve the output error before testing.");
  throw error;
} finally {
  await mongoose.disconnect();
}
