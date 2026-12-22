import { z } from "zod";
import { campusFor, distanceMetres, type Point } from "./geography.ts";

const id = z.string().regex(/^[a-f\d]{24}$/i, "Invalid record ID.");
const text = (max: number) => z.string().trim().min(1).max(max);
export const teachingTypes = ["lecture_room", "laboratory", "seminar_room"] as const;
export const scheduleInput = z.object({
  academicYear: text(30), semester: text(30),
  demands: z.array(z.object({
    course: id, department: id, cohort: text(100), lecturer: text(120), lecturerId: id.optional(),
    campus: z.enum(["main", "ridgeway"]), classSize: z.number().int().min(1).max(10000),
    weeklySessions: z.number().int().min(1).max(5),
    durationMinutes: z.number().int().min(30).max(240).multipleOf(30),
    roomType: z.enum(teachingTypes),
    equipment: z.array(text(100)).max(20),
    useEnrollments: z.boolean().default(false),
    maxSections: z.number().int().min(1).max(40).default(10),
  }).strict()).min(1).max(40),
}).strict().superRefine((value, ctx) => {
  if (value.demands.reduce((sum, demand) => sum + demand.weeklySessions, 0) > 80) ctx.addIssue({ code: "custom", message: "Allocate at most 80 weekly sessions per batch." });
  const identities = new Set<string>();
  for (const demand of value.demands) {
    const identity = `${demand.course}:${demand.department}:${normalise(demand.cohort)}`;
    if (identities.has(identity)) ctx.addIssue({ code: "custom", message: "Combine repeated course/cohort requirements into one demand." });
    identities.add(identity);
  }
});
export type ScheduleInput = z.infer<typeof scheduleInput>;
export type PlanningInput = Omit<ScheduleInput, "demands"> & {
  startsOn?: string; endsOn?: string;
  demands: (ScheduleInput["demands"][number] & {
    studentIds?: readonly string[]; sourceDemandIndex?: number; sectionNumber?: number;
  })[];
};
export type TeachingRoom = {
  id: string; code: string; name: string; capacity: number; spaceType: string; isAvailable: boolean;
  equipment: string[]; point: Point | null;
};
export type Allocation = {
  id?: string; course: string; department: string; room: string; cohort: string; lecturer: string;
  lecturerId?: string;
  academicYear: string; semester: string; dayOfWeek: number; startTime: string; endTime: string;
  classSize?: number; requiredEquipment?: string[]; roomType?: string;
  studentIds?: readonly string[];
  startsOn?: string; endsOn?: string;
};
export type ReservedSlot = { room: string; dayOfWeek: number; startTime: string; endTime: string; date?: string };
export type AssessmentWindow = { id?: string; start: number; end: number; studentIds: ReadonlySet<string> };
export type PlannedAllocation = Allocation & { demandIndex: number; sessionNumber: number; sectionNumber?: number; classSize: number; requiredEquipment: string[]; roomType: string };
export type ScheduleResult = {
  allocations: PlannedAllocation[];
  unscheduled: { demandIndex: number; sessionNumber: number; sectionNumber?: number; reason: string }[];
  warnings: string[];
  metrics: { requested: number; scheduled: number; estimatedWalkingMinutes: number; roomUtilisationPercent: number; searchLimited: boolean; candidateEvaluations: number };
};
type ScheduleSearchOptions = {
  beamWidth?: number;
  candidateLimit?: number;
  roomLimit?: number;
  maxEvaluations?: number;
  maxDurationMs?: number;
  firstFit?: boolean;
  repairConflicts?: boolean;
  timetablePriority?: boolean;
  priority?: "room" | "conflict";
};
export type ScheduleProgress = {
  completed: number;
  total: number;
  candidateEvaluations: number;
};
function compatibleTeachingRoom(room: TeachingRoom, requiredType: string,
  demand: { campus: string; classSize: number; equipment: string[] }, ignoreCapacity = false): boolean {
  const typeCompatible = room.spaceType === requiredType ||
    (requiredType === "lecture_room" && room.spaceType === "seminar_room");
  return typeCompatible && room.isAvailable && (ignoreCapacity || room.capacity >= demand.classSize) &&
    Boolean(room.point && campusFor(room.point)?.id === demand.campus) &&
    demand.equipment.every((item) => room.equipment.map(normalise).includes(normalise(item)));
}
export const normalise = (value: string) => value.trim().replace(/\s+/g, " ").toLowerCase();
export const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const clock = (value: number) => `${Math.floor(value / 60).toString().padStart(2, "0")}:${(value % 60).toString().padStart(2, "0")}`;
export function occursOnDate(allocation: { startsOn?: string | null; endsOn?: string | null }, date: string): boolean {
  return (!allocation.startsOn || allocation.startsOn <= date) && (!allocation.endsOn || date <= allocation.endsOn);
}

export function expandEnrollmentDemands(input: ScheduleInput, rooms: TeachingRoom[], roster: ReadonlyMap<string, readonly string[]>,
  assigned: ReadonlyMap<string, ReadonlySet<string>> = new Map()):
  { input: PlanningInput; deferredSections: number } | { error: string } {
  const demands: PlanningInput["demands"] = [];
  const used = new Set<string>();
  let taskCount = 0, deferredSections = 0;
  for (const [index, demand] of input.demands.entries()) {
    if (!demand.useEnrollments) { demands.push(demand); taskCount += demand.weeklySessions; continue; }
    if (used.has(demand.course)) return { error: "Use one enrollment-based requirement per course in a batch." };
    used.add(demand.course);
    const students = [...new Set(roster.get(demand.course) ?? [])].sort();
    if (!students.length) return { error: `No students are enrolled for requirement ${index + 1}.` };
    const alreadyAssigned = assigned.get(demand.course) ?? new Set<string>();
    const rosterSet = new Set(students);
    if ([...alreadyAssigned].some((student) => !rosterSet.has(student))) return { error: "Existing section membership no longer matches the course enrollment." };
    const capacity = Math.max(0, ...rooms.filter((room) =>
      compatibleTeachingRoom(room, demand.roomType, demand, true)).map((room) => room.capacity));
    const sectionSize = Math.min(demand.classSize, capacity);
    if (sectionSize < 1) return { error: `No suitable verified room is available for requirement ${index + 1}.` };
    const unassigned = students.filter((student) => !alreadyAssigned.has(student));
    const firstSectionNumber = Math.ceil(alreadyAssigned.size / sectionSize) + 1;
    let selectedSections = 0;
    for (let offset = 0; offset < unassigned.length; offset += sectionSize) {
      const studentIds = unassigned.slice(offset, offset + sectionSize);
      const sectionNumber = firstSectionNumber + Math.floor(offset / sectionSize);
      if (selectedSections >= demand.maxSections || taskCount + demand.weeklySessions > 80) { deferredSections++; continue; }
      demands.push({ ...demand, cohort: `${demand.cohort.slice(0, 80)} / section ${sectionNumber}`, classSize: studentIds.length,
        studentIds, sourceDemandIndex: index, sectionNumber });
      taskCount += demand.weeklySessions;
      selectedSections++;
    }
  }
  if (!demands.length) return { error: "All students in these requirements are already assigned to sections." };
  return { input: { ...input, demands }, deferredSections };
}

export function travelMinutes(a: TeachingRoom, b: TeachingRoom): number | null {
  if (a.id === b.id) return 5;
  if (!a.point || !b.point || !campusFor(a.point) || !campusFor(b.point)) return null;
  // Conservative walking estimate: 1.4x straight-line distance at 1.2 m/s, plus five minutes.
  return Math.ceil(distanceMetres(a.point, b.point) * 1.4 / 72) + 5;
}
type ConflictIdentity = Pick<Allocation, "department" | "cohort" | "lecturer" | "studentIds">;
const studentIdentitySets = new WeakMap<readonly string[], ReadonlySet<string>>();
function studentIdentitySet(ids: readonly string[]) {
  let set = studentIdentitySets.get(ids);
  if (!set) {
    set = new Set(ids);
    studentIdentitySets.set(ids, set);
  }
  return set;
}
function samePeople(a: ConflictIdentity, b: ConflictIdentity): boolean {
  if ((a.department === b.department && normalise(a.cohort) === normalise(b.cohort)) ||
    normalise(a.lecturer) === normalise(b.lecturer)) return true;
  if (!a.studentIds?.length || !b.studentIds?.length) return false;
  const smaller = a.studentIds.length <= b.studentIds.length ? a.studentIds : b.studentIds;
  const larger = studentIdentitySet(a.studentIds.length <= b.studentIds.length ? b.studentIds : a.studentIds);
  return smaller.some((student) => larger.has(student));
}
function allocationVariants(
  template: PlannedAllocation,
  input: PlanningInput,
  rooms: TeachingRoom[],
  fixed: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
  planned: PlannedAllocation[],
  deadline = Number.POSITIVE_INFINITY,
): { row: PlannedAllocation; blockers: PlannedAllocation[]; score: number }[] {
  const demand = input.demands.find((item, index) =>
    (item.sourceDemandIndex ?? index) === template.demandIndex &&
    item.sectionNumber === template.sectionNumber);
  if (!demand) return [];
  const eligible = rooms.filter((room) => compatibleTeachingRoom(room, demand.roomType, demand))
    .sort((a, b) => a.capacity - b.capacity || a.code.localeCompare(b.code));
  const occupied = [...fixed, ...planned];
  const usedDays = new Set(occupied.filter((row) => row.course === demand.course &&
    row.department === demand.department && normalise(row.cohort) === normalise(demand.cohort) &&
    row !== template).map((row) => row.dayOfWeek));
  const variants: { row: PlannedAllocation; blockers: PlannedAllocation[]; score: number }[] = [];
  for (let day = 1; day <= 5; day++) {
    if (usedDays.has(day)) continue;
    for (let start = 480; start + demand.durationMinutes <= 1020; start += 30) {
      const end = start + demand.durationMinutes;
      if (start < 780 && end > 720) continue;
      for (const room of eligible) {
        if (Date.now() >= deadline) return variants.sort((a, b) => a.score - b.score || a.row.room.localeCompare(b.row.room));
        const row: PlannedAllocation = {
          demandIndex: template.demandIndex, sessionNumber: template.sessionNumber,
          sectionNumber: template.sectionNumber, academicYear: input.academicYear, semester: input.semester,
          department: demand.department, course: demand.course, cohort: demand.cohort,
          lecturer: demand.lecturer, lecturerId: demand.lecturerId, room: room.id, dayOfWeek: day,
          startTime: clock(start), endTime: clock(end), classSize: demand.classSize,
          requiredEquipment: demand.equipment, roomType: room.spaceType, studentIds: demand.studentIds,
          startsOn: input.startsOn, endsOn: input.endsOn,
        };
        const fixedConflict = allocationConflict(row, fixed, rooms, bookings, assessmentWindows);
        if (fixedConflict) continue;
        const blockers = planned.filter((other) => other !== template &&
          allocationConflict(row, [other], rooms, bookings, assessmentWindows));
        const neighbours = planned.filter((other) => other.dayOfWeek === day &&
          other !== template && samePeople(row, other));
        const travelCost = neighbours.reduce((sum, other) => {
          const otherRoom = rooms.find((candidate) => candidate.id === other.room);
          return sum + (otherRoom ? travelMinutes(room, otherRoom) ?? 0 : 0);
        }, 0);
        variants.push({
          row, blockers,
          score: blockers.length * 1000 + travelCost * 3 +
            (room.capacity - demand.classSize) / Math.max(1, room.capacity) * 10 + start / 600 + day / 10,
        });
      }
    }
  }
  return variants.sort((a, b) => a.score - b.score || a.row.room.localeCompare(b.row.room));
}

function repairSchedule(
  input: PlanningInput,
  rooms: TeachingRoom[],
  fixed: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
  initial: PlannedAllocation[],
  missed: ScheduleResult["unscheduled"],
  maxAttempts = 20_000,
  deadline = Number.POSITIVE_INFINITY,
): { allocations: PlannedAllocation[]; unscheduled: ScheduleResult["unscheduled"]; repairs: number } {
  let repairs = 0;
  let attempts = 0;
  const missing = [...missed];
  function insert(template: PlannedAllocation, planned: PlannedAllocation[], depth: number): PlannedAllocation[] | null {
    if (attempts++ >= maxAttempts || Date.now() >= deadline) return null;
    const without = planned.filter((row) => row !== template);
    for (const variant of allocationVariants(template, input, rooms, fixed, bookings, assessmentWindows, without, deadline).slice(0, 24)) {
      if (Date.now() >= deadline) return null;
      if (!variant.blockers.length) return [...without, variant.row];
      if (depth === 0 || variant.blockers.length > 2) continue;
      let repaired = without.filter((row) => !variant.blockers.includes(row));
      repaired.push(variant.row);
      let complete = true;
      for (const blocker of variant.blockers.sort((a, b) =>
        b.sessionNumber - a.sessionNumber || a.demandIndex - b.demandIndex)) {
        const next = insert(blocker, repaired, depth - 1);
        if (!next) { complete = false; break; }
        repaired = next;
      }
      if (complete) return repaired;
    }
    return null;
  }
  let allocations = [...initial];
  const unscheduled: ScheduleResult["unscheduled"] = [];
  for (const item of missing) {
    const demandIndex = input.demands.findIndex((demand, index) =>
      (demand.sourceDemandIndex ?? index) === item.demandIndex &&
      demand.sectionNumber === item.sectionNumber);
    const demand = input.demands[demandIndex];
    if (demandIndex < 0 || !demand) { unscheduled.push(item); continue; }
    const template: PlannedAllocation = {
      ...item, academicYear: input.academicYear, semester: input.semester,
      department: demand.department, course: demand.course, cohort: demand.cohort, lecturer: demand.lecturer,
      lecturerId: demand.lecturerId,
      room: "", dayOfWeek: 0, startTime: "", endTime: "", classSize: demand.classSize,
      requiredEquipment: demand.equipment, roomType: demand.roomType, studentIds: demand.studentIds,
      startsOn: input.startsOn, endsOn: input.endsOn,
    };
    const repaired = insert(template, allocations, 2);
    if (repaired) { allocations = repaired; repairs++; }
    else unscheduled.push(item);
  }
  return { allocations, unscheduled, repairs };
}
export function overlapsAssessmentWindow(candidate: Allocation, window: AssessmentWindow): boolean {
  if (!candidate.studentIds?.some((student) => window.studentIds.has(student))) return false;
  const day = 86400000, week = 7 * day, offset = 2 * 3600000;
  const firstDay = Math.floor((window.start + offset) / day) * day;
  const weekday = new Date(firstDay).getUTCDay();
  let date = firstDay + ((candidate.dayOfWeek - weekday + 7) % 7) * day;
  let start = date + minutes(candidate.startTime) * 60000 - offset;
  if (start + (minutes(candidate.endTime) - minutes(candidate.startTime)) * 60000 <= window.start) {
    date += week;
    start += week;
  }
  if (candidate.startsOn) {
    const earliest = Date.parse(`${candidate.startsOn}T00:00:00Z`);
    if (date < earliest) {
      const weeks = Math.ceil((earliest - date) / week);
      date += weeks * week;
      start += weeks * week;
    }
  }
  if (candidate.endsOn && date > Date.parse(`${candidate.endsOn}T00:00:00Z`)) return false;
  return start < window.end && start + (minutes(candidate.endTime) - minutes(candidate.startTime)) * 60000 > window.start;
}
export function allocationConflict(candidate: Allocation, existing: Allocation[], rooms: TeachingRoom[], bookings: ReservedSlot[] = [], assessmentWindows: AssessmentWindow[] = []): string | null {
  const room = rooms.find((room) => room.id === candidate.room);
  if (!room || !room.isAvailable || !teachingTypes.some((type) => type === room.spaceType)) return "Choose an available lecture, seminar or laboratory room.";
  if (!room.point || !campusFor(room.point)) return "Room location is unverified: verify coordinates inside a UNZA campus.";
  if ((candidate.classSize ?? 0) > room.capacity) return "Class size exceeds room capacity.";
  if (candidate.roomType && candidate.roomType !== room.spaceType) return "Room type does not match the teaching requirement.";
  const equipment = new Set(room.equipment.map(normalise));
  if (candidate.requiredEquipment?.some((item) => !equipment.has(normalise(item)))) return "Room is missing required teaching equipment.";
  const start = minutes(candidate.startTime), end = minutes(candidate.endTime);
  if (start >= end || start < 420 || end > 1260) return "Teaching must be between 07:00 and 21:00 on one day.";
  for (const other of existing) {
    if ((candidate.id && candidate.id === other.id) || candidate.dayOfWeek !== other.dayOfWeek) continue;
    if (candidate.endsOn && other.startsOn && candidate.endsOn < other.startsOn ||
      other.endsOn && candidate.startsOn && other.endsOn < candidate.startsOn) continue;
    const people = samePeople(candidate, other);
    const otherStart = minutes(other.startTime), otherEnd = minutes(other.endTime);
    if ((people || candidate.room === other.room) && start < otherEnd && end > otherStart) return "Room, cohort, lecturer or enrolled student overlaps another allocation.";
    if (people) {
      const otherRoom = rooms.find((room) => room.id === other.room);
      const travel = otherRoom ? travelMinutes(room, otherRoom) : null;
      if (travel === null) return "Travel cannot be checked: verify campus coordinates for both rooms.";
      const gap = start >= otherEnd ? start - otherEnd : otherStart - end;
      if (gap < travel) return `Insufficient cohort/lecturer/student transfer time: need ${travel} minutes between ${room.code} and ${otherRoom?.code}.`;
    }
  }
  if (bookings.some((booking) => booking.room === candidate.room && booking.dayOfWeek === candidate.dayOfWeek &&
    (!booking.date || occursOnDate(candidate, booking.date)) &&
    start < minutes(booking.endTime) && end > minutes(booking.startTime))) return "Room has a pending or confirmed student booking.";
  if (assessmentWindows.some((window) => overlapsAssessmentWindow(candidate, window))) return "An enrolled student has an overlapping online assessment.";
  return null;
}

function* generateScheduleSteps(input: PlanningInput, rooms: TeachingRoom[], existing: Allocation[], bookings: ReservedSlot[], assessmentWindows: AssessmentWindow[] = [],
  options: ScheduleSearchOptions = {}): Generator<ScheduleProgress, ScheduleResult> {
  const startedAt = Date.now();
  const deadline = options.maxDurationMs ? startedAt + options.maxDurationMs : Number.POSITIVE_INFINITY;
  const searchDeadline = Number.isFinite(deadline) ? startedAt + Math.floor(options.maxDurationMs! * 0.8) : deadline;
  const planningBookings = options.timetablePriority ? [] : bookings;
  const eligible = input.demands.map((demand) => {
    const matches = rooms.filter((room) => compatibleTeachingRoom(room, demand.roomType, demand))
      .sort((a, b) => a.capacity - b.capacity || a.code.localeCompare(b.code));
    return options.roomLimit ? matches.slice(0, options.roomLimit) : matches;
  });
  const tasks = input.demands.flatMap((demand, demandIndex) => Array.from({ length: demand.weeklySessions }, (_, i) => ({ demandIndex, sessionNumber: i + 1 })));
  const conflictDegree = options.priority === "conflict"
    ? input.demands.map((demand, index) => input.demands.reduce((count, other, otherIndex) =>
      count + (index !== otherIndex && samePeople(demand, other) ? 1 : 0), 0))
    : input.demands.map(() => 0);
  tasks.sort((a, b) => eligible[a.demandIndex].length - eligible[b.demandIndex].length ||
      conflictDegree[b.demandIndex] - conflictDegree[a.demandIndex] ||
      input.demands[b.demandIndex].durationMinutes - input.demands[a.demandIndex].durationMinutes ||
      input.demands[b.demandIndex].classSize - input.demands[a.demandIndex].classSize ||
      a.demandIndex - b.demandIndex || a.sessionNumber - b.sessionNumber);
  type State = { rows: PlannedAllocation[]; missed: ScheduleResult["unscheduled"]; score: number };
  let states: State[] = [{ rows: [], missed: [], score: 0 }];
  let evaluations = 0, searchLimited = false;
  const maxEvaluations = options.maxEvaluations ?? 500000;
  const candidateLimit = options.candidateLimit ?? 8;
  const beamWidth = options.beamWidth ?? 16;
  for (const [taskIndex, task] of tasks.entries()) {
    const demand = input.demands[task.demandIndex];
    const next: State[] = [];
    for (const state of states) {
      const occupied = [...existing, ...state.rows];
      const peopleOccupied = occupied.filter((other) => samePeople(demand, other));
      const peopleOccupiedByDay = new Map<number, Allocation[]>();
      for (const other of peopleOccupied) {
        if (!peopleOccupiedByDay.has(other.dayOfWeek)) peopleOccupiedByDay.set(other.dayOfWeek, []);
        peopleOccupiedByDay.get(other.dayOfWeek)!.push(other);
      }
      const occupiedByRoomAndDay = new Map<string, Allocation[]>();
      for (const other of occupied) {
        const key = `${other.room}:${other.dayOfWeek}`;
        if (!occupiedByRoomAndDay.has(key)) occupiedByRoomAndDay.set(key, []);
        occupiedByRoomAndDay.get(key)!.push(other);
      }
      const candidates: { row: PlannedAllocation; score: number }[] = [];
      let lastReason = "No available slot satisfies the room, people, travel and booking constraints.";
      const usedDays = new Set(occupied.filter((row) => row.course === demand.course && row.department === demand.department &&
        normalise(row.cohort) === normalise(demand.cohort)).map((row) => row.dayOfWeek));
      for (let day = 1; day <= 5; day++) {
        if (usedDays.has(day)) continue;
        for (let start = 480; start + demand.durationMinutes <= 1020; start += 30) {
          const end = start + demand.durationMinutes;
          if (start < 780 && end > 720) continue;
          for (const room of eligible[task.demandIndex]) {
            if (evaluations >= maxEvaluations || Date.now() >= searchDeadline) { searchLimited = true; break; }
            evaluations++;
            const row: PlannedAllocation = {
              ...task, demandIndex: demand.sourceDemandIndex ?? task.demandIndex, sectionNumber: demand.sectionNumber,
              academicYear: input.academicYear, semester: input.semester,
              department: demand.department, course: demand.course, cohort: demand.cohort, lecturer: demand.lecturer,
              lecturerId: demand.lecturerId,
              room: room.id, dayOfWeek: day, startTime: clock(start), endTime: clock(end),
              classSize: demand.classSize, requiredEquipment: demand.equipment, roomType: room.spaceType,
              studentIds: demand.studentIds,
              startsOn: input.startsOn, endsOn: input.endsOn,
            };
            const relevant = [...new Set([
              ...(peopleOccupiedByDay.get(day) ?? []),
              ...(occupiedByRoomAndDay.get(`${room.id}:${day}`) ?? []),
            ])];
            const conflict = allocationConflict(row, relevant, rooms, planningBookings, assessmentWindows);
            if (conflict) { lastReason = conflict; continue; }
            const neighbours = occupied.filter((other) => other.dayOfWeek === day && samePeople(row, other));
            const travelCost = neighbours.reduce((sum, other) => {
              const otherRoom = rooms.find((room) => room.id === other.room);
              return sum + (otherRoom ? travelMinutes(room, otherRoom) ?? 0 : 0);
            }, 0);
            const dailyLoad = neighbours.reduce((sum, other) => sum + minutes(other.endTime) - minutes(other.startTime), 0);
            const score = travelCost * 3 + dailyLoad / 30 + (room.capacity - demand.classSize) / Math.max(1, room.capacity) * 10 + start / 600 + day / 10;
            candidates.push({ row, score });
            if (options.firstFit) break;
          }
          if (options.firstFit && candidates.length) break;
          if (searchLimited) break;
        }
        if (options.firstFit && candidates.length) break;
        if (searchLimited) break;
      }
      candidates.sort((a, b) => a.score - b.score || a.row.room.localeCompare(b.row.room));
      for (const candidate of candidates.slice(0, candidateLimit)) next.push({ rows: [...state.rows, candidate.row], missed: state.missed, score: state.score + candidate.score });
      next.push({ ...state, missed: [...state.missed, { ...task, demandIndex: demand.sourceDemandIndex ?? task.demandIndex, sectionNumber: demand.sectionNumber, reason: !eligible[task.demandIndex].length
        ? "No verified available room on the selected campus meets capacity, room type and equipment requirements."
        : searchLimited ? "Bounded search exhausted. Reduce this batch or revise requirements; this is not proof of infeasibility." : lastReason }] });
    }
    states = next.sort((a, b) => a.missed.length - b.missed.length || a.score - b.score).slice(0, beamWidth);
    yield { completed: taskIndex + 1, total: tasks.length, candidateEvaluations: evaluations };
  }
  const best = states[0];
  const repaired = options.repairConflicts && best.missed.length && Date.now() < deadline
    ? repairSchedule(input, rooms, existing, planningBookings, assessmentWindows, best.rows, best.missed, 5000, deadline)
    : { allocations: best.rows, unscheduled: best.missed, repairs: 0 };
  const allocations = repaired.allocations.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime) || a.room.localeCompare(b.room));
  let walking = 0;
  const proposed = new Set<Allocation>(allocations);
  const people = new Map<string, Allocation[]>();
  for (const row of [...existing, ...allocations]) {
    for (const key of [`lecturer:${normalise(row.lecturer)}`, `cohort:${row.department}:${normalise(row.cohort)}`,
      ...(row.studentIds ?? []).map((student) => `student:${student}`)]) {
      if (!people.has(key)) people.set(key, []);
      people.get(key)!.push(row);
    }
  }
  for (const rows of people.values()) {
    rows.sort((a, b) => a.dayOfWeek - b.dayOfWeek || a.startTime.localeCompare(b.startTime));
    for (let i = 1; i < rows.length; i++) {
      const a = rows[i - 1], b = rows[i];
      if (a.dayOfWeek !== b.dayOfWeek || (!proposed.has(a) && !proposed.has(b))) continue;
      const ar = rooms.find((room) => room.id === a.room), br = rooms.find((room) => room.id === b.room);
      if (ar && br) walking += Math.max(0, (travelMinutes(ar, br) ?? 5) - 5);
    }
  }
  const capacity = allocations.reduce((sum, row) => sum + (rooms.find((room) => room.id === row.room)?.capacity ?? 0), 0);
  return {
    allocations, unscheduled: repaired.unscheduled,
    warnings: [
      "Travel times are conservative walking estimates, not verified pedestrian routes or shuttle schedules. Confirm accessibility and real routes before publishing.",
      options.timetablePriority
        ? "Timetable drafts take priority over pending or confirmed room bookings. Conflicting bookings remain active until a timetable allocation is published, then are cancelled atomically."
        : "Existing drafts, published allocations and future pending/confirmed bookings are preserved. Allocations without teaching dates are conservatively treated as concurrent.",
      ...(repaired.repairs ? [`Conflict repair relocated existing preview sessions to allocate ${repaired.repairs} additional session${repaired.repairs === 1 ? "" : "s"}.`] : []),
      ...(rooms.some((room) => room.isAvailable && (!room.point || !campusFor(room.point))) ? ["Some rooms were excluded because their campus coordinates need verification."] : []),
      ...(searchLimited ? ["Search budget reached: this heuristic does not guarantee a globally optimal or complete timetable."] : []),
    ],
    metrics: { requested: tasks.length, scheduled: allocations.length, estimatedWalkingMinutes: walking,
      roomUtilisationPercent: capacity ? Math.round(allocations.reduce((sum, row) => sum + row.classSize, 0) / capacity * 100) : 0, searchLimited, candidateEvaluations: evaluations },
  };
}

export function generateSchedule(input: PlanningInput, rooms: TeachingRoom[], existing: Allocation[], bookings: ReservedSlot[], assessmentWindows: AssessmentWindow[] = [],
  options: ScheduleSearchOptions = {}): ScheduleResult {
  const steps = generateScheduleSteps(input, rooms, existing, bookings, assessmentWindows, options);
  let step = steps.next();
  while (!step.done) step = steps.next();
  return step.value;
}

export async function generateScheduleAsync(input: PlanningInput, rooms: TeachingRoom[], existing: Allocation[], bookings: ReservedSlot[], assessmentWindows: AssessmentWindow[] = [],
  options: ScheduleSearchOptions = {}, onProgress?: (progress: ScheduleProgress) => void | Promise<void>): Promise<ScheduleResult> {
  const steps = generateScheduleSteps(input, rooms, existing, bookings, assessmentWindows, options);
  let step = steps.next();
  while (!step.done) {
    await onProgress?.(step.value);
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    step = steps.next();
  }
  return step.value;
}
