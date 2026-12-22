import assert from "node:assert/strict";
import { test } from "node:test";
import { inheritedSectionPolicy, planSchoolSchedule, planSchoolScheduleAsync } from "./school-scheduler.ts";
import { scheduleInput, type TeachingRoom } from "./scheduler.ts";

const department = "100000000000000000000001";
const first = "200000000000000000000001";
const second = "200000000000000000000002";
const room: TeachingRoom = { id: "300000000000000000000001", code: "R1", name: "Room", capacity: 30,
  spaceType: "lecture_room", isAvailable: true, equipment: [], point: { latitude: -15.3948733, longitude: 28.3315259 } };
const base = { department, cohort: "First", lecturer: "Unassigned lecturer: First", campus: "main",
  classSize: 1, weeklySessions: 1, durationMinutes: 60, roomType: "lecture_room", equipment: [], useEnrollments: true, maxSections: 1 };
const demands = [
  scheduleInput.parse({ academicYear: "2027", semester: "1", demands: [{ ...base, course: first }] }).demands[0],
  scheduleInput.parse({ academicYear: "2027", semester: "1", demands: [{ ...base, course: second, cohort: "Second", lecturer: "Unassigned lecturer: Second" }] }).demands[0],
];
const input = { academicYear: "2027", semester: "1", startsOn: "2027-01-12", endsOn: "2027-04-20", demands };

test("school-wide scheduling carries conflicts and course indices across batches", () => {
  const roster = new Map([[first, ["a", "b"]], [second, ["a"]]]);
  const planned = planSchoolSchedule(input, [room], [], [], [], roster, new Map());
  assert.ok("result" in planned);
  assert.equal(planned.result.metrics.requested, 3);
  assert.equal(planned.result.unscheduled.length, 0);
  assert.deepEqual(planned.result.allocations.map((row) => row.demandIndex).sort(), [0, 0, 1]);
  const student = planned.result.allocations.filter((row) => row.studentIds?.includes("a"));
  assert.equal(student.length, 2);
  assert.ok(student[0].dayOfWeek !== student[1].dayOfWeek || student[0].endTime < student[1].startTime || student[1].endTime < student[0].startTime);
});

test("school-wide async scheduling reports completed session progress", async () => {
  const progress: { pass: number; completed: number; total: number }[] = [];
  const planned = await planSchoolScheduleAsync(
    input, [room], [], [], [], new Map([[first, ["a", "b"]], [second, ["a"]]]), new Map(),
    (update) => { progress.push(update); },
  );
  assert.ok("result" in planned);
  assert.ok(progress.length >= 3);
  assert.equal(progress.at(-1)?.pass, 1);
  assert.equal(progress.at(-1)?.completed, 3);
  assert.equal(progress.at(-1)?.total, 3);
  assert.ok(progress.every((update, index) => index === 0 || update.completed >= progress[index - 1].completed));
});

test("school-wide scheduling reports missing verified rooms without saving an incomplete plan", () => {
  const planned = planSchoolSchedule(input, [], [], [], [], new Map([[first, ["a"]], [second, ["a"]]]), new Map());
  assert.ok("error" in planned);
  assert.match(planned.error, /No suitable verified room/);
});

test("school-wide scheduling skips previously assigned sections but still schedules other courses", () => {
  const planned = planSchoolSchedule(input, [room], [], [], [], new Map([[first, ["a"]], [second, ["a"]]]), new Map([[first, new Set(["a"])]]));
  assert.ok("result" in planned);
  assert.equal(planned.result.metrics.requested, 1);
  assert.equal(planned.result.allocations[0].course, second);
  assert.equal(planned.result.allocations[0].demandIndex, 1);
});

test("school-wide scheduling relocates teaching into lower-priority booked rooms", () => {
  const bookings = Array.from({ length: 5 }, (_, day) => ({
    room: room.id, dayOfWeek: day + 1, startTime: "07:00", endTime: "17:00",
  }));
  const planned = planSchoolSchedule(input, [room], [], bookings, [], new Map([[first, ["a"]], [second, ["b"]]]), new Map());
  assert.ok("result" in planned);
  assert.equal(planned.result.unscheduled.length, 0);
  assert.equal(planned.result.allocations.length, 2);
  assert.ok(planned.result.warnings.some((warning) => warning.includes("take priority")));
});

test("school-wide scheduling inherits valid section size and room type per course", () => {
  const existing = [{ id: "section-a", academicYear: "2027", semester: "1", department, course: first,
    room: room.id, cohort: "First / section 1", lecturer: "Lecturer A", dayOfWeek: 1, startTime: "08:00", endTime: "09:00",
    classSize: 18, roomType: "seminar_room", studentIds: ["a"] }];
  assert.deepEqual(inheritedSectionPolicy(existing, "2027", "1", first, { classSize: 60, roomType: "lecture_room" }), {
    classSize: 60, roomType: "seminar_room",
    lecturer: "Lecturer A",
  });
  assert.deepEqual(inheritedSectionPolicy(existing, "2027", "2", first, { classSize: 60, roomType: "lecture_room" }), {
    classSize: 60, roomType: "lecture_room",
    lecturer: undefined,
  });
});

test("school-wide scheduling does not inherit a conflicting lecturer", () => {
  const existing = [
    { id: "section-a", academicYear: "2027", semester: "1", department, course: first, room: room.id,
      cohort: "First / section 1", lecturer: "Lecturer A", dayOfWeek: 1, startTime: "08:00", endTime: "09:00", studentIds: ["a"] },
    { id: "section-b", academicYear: "2027", semester: "1", department, course: first, room: room.id,
      cohort: "First / section 1", lecturer: "Lecturer B", dayOfWeek: 2, startTime: "08:00", endTime: "09:00", studentIds: ["a"] },
  ];
  assert.equal(inheritedSectionPolicy(existing, "2027", "1", first, {
    classSize: 60, roomType: "lecture_room", lecturer: "Unassigned lecturer: First",
  }).lecturer, "Unassigned lecturer: First");
});
