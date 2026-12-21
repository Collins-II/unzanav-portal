import assert from "node:assert/strict";
import { test } from "node:test";
import { campusFor, campuses, distanceMetres, insideCampus } from "./geography.ts";
import { allocationConflict, expandEnrollmentDemands, generateSchedule, overlapsAssessmentWindow, scheduleInput, travelMinutes, minutes, clock, type Allocation, type TeachingRoom } from "./scheduler.ts";
import { resourceSchemas } from "./policy.ts";

const department = "100000000000000000000001", course = "200000000000000000000001";
const room: TeachingRoom = { id: "300000000000000000000001", name: "Test lecture room", code: "T1", spaceType: "lecture_room", capacity: 60, isAvailable: true, equipment: ["Projector"], point: { latitude: -15.3948733, longitude: 28.3315259 } };
const farRoom: TeachingRoom = { ...room, id: "300000000000000000000002", code: "T2", point: { latitude: -15.397, longitude: 28.337 } };
const ridgeway: TeachingRoom = { ...room, id: "300000000000000000000003", code: "R1", point: { latitude: -15.4280748, longitude: 28.3096636 } };
const allocation: Allocation = { academicYear: "2026", semester: "1", department, course, room: room.id, cohort: "Year 1", lecturer: "Lecturer A", dayOfWeek: 1, startTime: "08:00", endTime: "09:00", classSize: 30, requiredEquipment: ["projector"] };
function input(overrides = {}) {
  return scheduleInput.parse({ academicYear: "2026", semester: "1", demands: [{ course, department, cohort: "Year 1", lecturer: "Lecturer A", campus: "main", classSize: 30, weeklySessions: 3, durationMinutes: 60, roomType: "lecture_room", equipment: ["projector"], ...overrides }] });
}
test("UNZA outlines distinguish campuses and exclude Lusaka/corner coordinates", () => {
  assert.equal(campusFor(room.point!)?.id, "main");
  assert.equal(campusFor(ridgeway.point!)?.id, "ridgeway");
  assert.equal(campusFor({ latitude: -15.4167, longitude: 28.2833 }), undefined);
  assert.equal(campusFor({ latitude: -15.402, longitude: 28.3227 }), undefined);
  assert.equal(campusFor({ latitude: NaN, longitude: 28.3 }), undefined);
  for (const campus of campuses) assert.equal(insideCampus({ latitude: campus.polygon[0][1], longitude: campus.polygon[0][0] }, campus), true);
});
test("room API schema rejects off-campus manual coordinates and accepts both campuses", () => {
  const fields = { code: "T", name: "Test", building: "Test", capacity: 30, spaceType: "lecture_room", isAvailable: true };
  assert.equal(resourceSchemas.rooms.safeParse({ ...fields, ...room.point }).success, true);
  assert.equal(resourceSchemas.rooms.safeParse({ ...fields, ...ridgeway.point }).success, true);
  assert.equal(resourceSchemas.rooms.safeParse({ ...fields, latitude: 0, longitude: 0 }).success, false);
});
test("travel estimate enforces exact walking and five-minute thresholds", () => {
  assert.equal(distanceMetres(room.point!, room.point!), 0);
  assert.equal(travelMinutes(room, room), 5);
  const required = travelMinutes(room, farRoom)!;
  assert.ok(required > 5);
  const existing = [{ ...allocation, room: farRoom.id }];
  assert.match(allocationConflict({ ...allocation, startTime: clock(540 + required - 1), endTime: clock(600 + required) }, existing, [room, farRoom]) || "", /transfer/);
  assert.equal(allocationConflict({ ...allocation, startTime: clock(540 + required), endTime: clock(600 + required) }, existing, [room, farRoom]), null);
  assert.match(allocationConflict({ ...allocation, startTime: "09:04", endTime: "10:00" }, [allocation], [room]) || "", /transfer/);
  assert.equal(allocationConflict({ ...allocation, startTime: "09:05", endTime: "10:00" }, [allocation], [room]), null);
});
test("cross-campus travel is not treated as an ordinary changeover", () => {
  assert.ok(travelMinutes(room, ridgeway)! > 60);
  assert.match(allocationConflict({ ...allocation, room: ridgeway.id, startTime: "09:30", endTime: "10:30" }, [allocation], [room, ridgeway]) || "", /transfer/);
});
test("unknown room coordinates never receive a success-shaped travel estimate", () => {
  assert.equal(travelMinutes(room, { ...farRoom, point: null }), null);
  assert.match(allocationConflict({ ...allocation, room: farRoom.id, startTime: "14:00", endTime: "15:00" }, [allocation], [room, { ...farRoom, point: null }]) || "", /verify/);
});
test("room, lecturer and cohort conflicts are normalized and terms conservatively overlap", () => {
  const candidate = { ...allocation, room: farRoom.id, cohort: "Other", lecturer: "  LECTURER   a ", academicYear: "2027" };
  assert.match(allocationConflict(candidate, [allocation], [room, farRoom]) || "", /overlaps/);
  assert.match(allocationConflict({ ...candidate, lecturer: "Other", cohort: " year  1 " }, [allocation], [room, farRoom]) || "", /overlaps/);
  assert.equal(allocationConflict({ ...candidate, lecturer: "Other", dayOfWeek: 2 }, [allocation], [room, farRoom]), null);
});
test("shared enrolled students cannot overlap or miss the required transfer time across cohorts", () => {
  const first = { ...allocation, studentIds: ["student-1", "student-2"] };
  const carriedCourse = { ...allocation, room: farRoom.id, course: "200000000000000000000002",
    cohort: "Year 2", lecturer: "Other lecturer", studentIds: ["student-2", "student-3"] };
  assert.match(allocationConflict(carriedCourse, [first], [room, farRoom]) || "", /student overlaps/);
  const required = travelMinutes(room, farRoom)!;
  assert.match(allocationConflict({ ...carriedCourse, startTime: clock(540 + required - 1), endTime: clock(600 + required) }, [first], [room, farRoom]) || "", /transfer/);
  assert.equal(allocationConflict({ ...carriedCourse, startTime: clock(540 + required), endTime: clock(600 + required) }, [first], [room, farRoom]), null);
  assert.equal(allocationConflict({ ...carriedCourse, studentIds: ["student-3"] }, [first], [room, farRoom]), null);
});
test("online assessment windows block shared students only on actual teaching dates", () => {
  const teaching = { ...allocation, startsOn: "2027-01-12", endsOn: "2027-04-20", studentIds: ["carry"] };
  const window = { start: Date.parse("2027-01-17T20:00:00Z"), end: Date.parse("2027-01-18T07:00:00Z"), studentIds: new Set(["carry"]) };
  assert.equal(overlapsAssessmentWindow(teaching, window), true);
  assert.match(allocationConflict(teaching, [], [room], [], [window]) || "", /online assessment/);
  assert.equal(overlapsAssessmentWindow({ ...teaching, studentIds: ["other"] }, window), false);
  assert.equal(overlapsAssessmentWindow(teaching, { ...window, end: Date.parse("2027-01-18T06:00:00Z") }), false);
  assert.equal(overlapsAssessmentWindow(teaching, { ...window, start: Date.parse("2027-04-25T20:00:00Z"), end: Date.parse("2027-04-26T08:00:00Z") }), false);
});
test("enrollment-based requirements split deterministically by room and requested capacities", () => {
  const request = input({ useEnrollments: true, classSize: 50, weeklySessions: 1 });
  const roster = new Map([[course, Array.from({ length: 125 }, (_, i) => `student-${String(i).padStart(3, "0")}`)]]);
  const expanded = expandEnrollmentDemands(request, [room], roster);
  assert.ok("input" in expanded);
  assert.deepEqual(expanded.input.demands.map((row) => row.classSize), [50, 50, 25]);
  assert.equal(new Set(expanded.input.demands.flatMap((row) => row.studentIds ?? [])).size, 125);
  const capped = expandEnrollmentDemands(input({ useEnrollments: true, classSize: 100, weeklySessions: 1 }), [room], roster);
  assert.ok("input" in capped);
  assert.deepEqual(capped.input.demands.map((row) => row.classSize), [60, 60, 5]);
  const missing = expandEnrollmentDemands(request, [room], new Map());
  assert.ok("error" in missing);
});
test("large enrollments can be resumed in bounded batches without splitting or repeating sections", () => {
  const request = input({ useEnrollments: true, classSize: 30, weeklySessions: 2, maxSections: 40 });
  const students = Array.from({ length: 2000 }, (_, i) => `student-${String(i).padStart(4, "0")}`);
  const roster = new Map([[course, students]]);
  const first = expandEnrollmentDemands(request, [room], roster);
  assert.ok("input" in first);
  assert.equal(first.input.demands.length, 40);
  assert.equal(first.deferredSections, 27);
  const assigned = new Set(first.input.demands.flatMap((row) => row.studentIds ?? []));
  const second = expandEnrollmentDemands(request, [room], roster, new Map([[course, assigned]]));
  assert.ok("input" in second);
  assert.equal(second.input.demands.length, 27);
  assert.equal(second.deferredSections, 0);
  const rest = second.input.demands.flatMap((row) => row.studentIds ?? []);
  assert.equal(new Set([...assigned, ...rest]).size, 2000);
  assert.ok(rest.every((student) => !assigned.has(student)));
});
test("existing section membership does not need to match sorted roster chunks", () => {
  const request = input({ useEnrollments: true, classSize: 2, weeklySessions: 1 });
  const roster = new Map([[course, ["s1", "s2", "s3", "s4"]]]);
  const expanded = expandEnrollmentDemands(request, [room], roster, new Map([[course, new Set(["s2", "s4"])]]));
  assert.ok("input" in expanded);
  assert.deepEqual(expanded.input.demands.flatMap((row) => row.studentIds ?? []), ["s1", "s3"]);
  assert.equal(expanded.input.demands[0].sectionNumber, 2);
  assert.equal(expanded.deferredSections, 0);
});
test("generated sections retain student identities and avoid carry-over conflicts", () => {
  const request = input({ useEnrollments: true, classSize: 2, weeklySessions: 1 });
  request.demands.push({ ...request.demands[0], course: "200000000000000000000002", cohort: "Year 2", lecturer: "Another lecturer" });
  const roster = new Map([[course, ["s1", "s2", "s3"]], ["200000000000000000000002", ["s3", "s4"]]]);
  const expanded = expandEnrollmentDemands(request, [room, farRoom], roster);
  assert.ok("input" in expanded);
  const result = generateSchedule(expanded.input, [room, farRoom], [], []);
  assert.equal(result.allocations.length, 3);
  for (const row of result.allocations) assert.equal(allocationConflict(row, result.allocations.filter((other) => other !== row), [room, farRoom]), null);
  assert.equal(result.allocations.filter((row) => row.studentIds?.includes("s3")).length, 2);
});
test("capacity, equipment, teaching space type, availability and bookings are hard constraints", () => {
  assert.match(allocationConflict({ ...allocation, classSize: 61 }, [], [room]) || "", /capacity/);
  assert.match(allocationConflict({ ...allocation, requiredEquipment: ["Microscope"] }, [], [room]) || "", /equipment/);
  assert.match(allocationConflict({ ...allocation, roomType: "laboratory" }, [], [room]) || "", /type/);
  assert.match(allocationConflict(allocation, [], [{ ...room, isAvailable: false }]) || "", /available/);
  assert.match(allocationConflict(allocation, [], [{ ...room, spaceType: "office" }]) || "", /available/);
  assert.match(allocationConflict(allocation, [], [room], [{ room: room.id, dayOfWeek: 1, startTime: "08:30", endTime: "09:30" }]) || "", /booking/);
  assert.equal(allocationConflict(allocation, [], [room], [{ room: room.id, dayOfWeek: 1, startTime: "09:00", endTime: "10:00" }]), null);
});
test("dated teaching only conflicts with allocations and bookings within its term", () => {
  const term = { ...allocation, startsOn: "2027-01-12", endsOn: "2027-04-20" };
  const booking = { room: room.id, dayOfWeek: 1, startTime: "08:00", endTime: "09:00" };
  assert.equal(allocationConflict(term, [], [room], [{ ...booking, date: "2027-01-11" }]), null);
  assert.match(allocationConflict(term, [], [room], [{ ...booking, date: "2027-01-18" }]) || "", /booking/);
  assert.equal(allocationConflict(term, [{ ...allocation, startsOn: "2026-01-01", endsOn: "2026-12-31" }], [room]), null);
  assert.match(allocationConflict(term, [allocation], [room]) || "", /overlaps/);
});
test("preview generates the exact requested number on separate weekdays outside lunch", () => {
  const result = generateSchedule(input(), [room], [], []);
  assert.equal(result.allocations.length, 3);
  assert.equal(result.unscheduled.length, 0);
  assert.equal(new Set(result.allocations.map((row) => row.dayOfWeek)).size, 3);
  for (const row of result.allocations) {
    assert.ok(row.dayOfWeek >= 1 && row.dayOfWeek <= 5);
    assert.equal(minutes(row.endTime) - minutes(row.startTime), 60);
    assert.ok(minutes(row.startTime) >= 480 && minutes(row.endTime) <= 1020);
    assert.ok(!(minutes(row.startTime) < 780 && minutes(row.endTime) > 720));
  }
  assert.equal(result.metrics.roomUtilisationPercent, 50);
});
test("existing drafts/bookings are preserved and all generated rows pass the same validator", () => {
  const existing = [{ ...allocation, id: "400000000000000000000001" }];
  const bookings = [{ room: room.id, dayOfWeek: 2, startTime: "08:00", endTime: "12:00" }];
  const snapshot = JSON.stringify(existing);
  const result = generateSchedule(input(), [room, farRoom], existing, bookings);
  assert.equal(result.allocations.length, 3);
  assert.equal(JSON.stringify(existing), snapshot);
  for (const row of result.allocations) assert.equal(allocationConflict(row, [...existing, ...result.allocations.filter((other) => other !== row)], [room, farRoom], bookings), null);
});
test("room selection respects campus and excludes unverified or insufficient rooms", () => {
  const result = generateSchedule(input({ campus: "ridgeway" }), [room, ridgeway, { ...farRoom, point: null }], [], []);
  assert.equal(result.allocations.length, 3);
  assert.ok(result.allocations.every((row) => row.room === ridgeway.id));
  const missing = generateSchedule(input({ classSize: 200 }), [room], [], []);
  assert.equal(missing.allocations.length, 0);
  assert.equal(missing.unscheduled.length, 3);
  assert.match(missing.unscheduled[0].reason, /No verified/);
});
test("lecture requirements can fall back to suitable seminar rooms", () => {
  const seminar: TeachingRoom = { ...room, id: "300000000000000000000005", code: "S1",
    spaceType: "seminar_room", capacity: 40 };
  const result = generateSchedule(input({ classSize: 30 }), [seminar], [], []);
  assert.equal(result.allocations.length, 3);
  assert.ok(result.allocations.every((row) => row.room === seminar.id && row.roomType === "seminar_room"));
  assert.equal(generateSchedule(input({ roomType: "laboratory" }), [seminar], [], []).unscheduled.length, 3);
});
test("multiple course and lecturer requirements remain conflict-free across both campuses", () => {
  const request = input({ weeklySessions: 2 });
  request.demands.push({ ...request.demands[0], course: "200000000000000000000002", campus: "ridgeway" });
  const result = generateSchedule(request, [room, farRoom, ridgeway], [], []);
  assert.equal(result.allocations.length, 4);
  for (const row of result.allocations) assert.equal(allocationConflict(row, result.allocations.filter((other) => other !== row), [room, farRoom, ridgeway]), null);
});
test("scheduler is deterministic and validates exact batch/duration limits", () => {
  assert.deepEqual(generateSchedule(input(), [room, farRoom], [], []), generateSchedule(input(), [room, farRoom], [], []));
  assert.equal(scheduleInput.safeParse({ ...input(), demands: [{ ...input().demands[0], durationMinutes: 45 }] }).success, false);
  assert.equal(scheduleInput.safeParse({ ...input(), demands: [input().demands[0], input().demands[0]] }).success, false);
  const demands = Array.from({ length: 17 }, (_, i) => ({ ...input().demands[0], course: (i + 1).toString(16).padStart(24, "0"), weeklySessions: 5 }));
  assert.equal(scheduleInput.safeParse({ ...input(), demands: demands.slice(0, 16) }).success, true);
  assert.equal(scheduleInput.safeParse({ ...input(), demands }).success, false);
});
test("maximum-size requests account for every session and respect the search budget", () => {
  const request = input({ weeklySessions: 5 });
  request.demands = Array.from({ length: 16 }, (_, i) => ({ ...request.demands[0], course: (i + 1).toString(16).padStart(24, "0") }));
  const result = generateSchedule(request, [room, farRoom, { ...farRoom, id: "300000000000000000000004", code: "T4" }], [], []);
  assert.equal(result.metrics.requested, 80);
  assert.equal(result.allocations.length + result.unscheduled.length, 80);
  assert.ok(result.metrics.candidateEvaluations <= 500000);
  for (const row of result.allocations) assert.equal(allocationConflict(row, result.allocations.filter((other) => other !== row), [room, farRoom, { ...farRoom, id: "300000000000000000000004", code: "T4" }]), null);
});
