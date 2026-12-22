import { expandEnrollmentDemands, generateSchedule, generateScheduleAsync, teachingTypes, type Allocation, type AssessmentWindow, type PlanningInput, type ReservedSlot, type ScheduleInput, type ScheduleProgress, type ScheduleResult, type TeachingRoom } from "./scheduler.ts";

export const unassignedLecturerPrefix = "Unassigned lecturer:";

export function inheritedSectionPolicy(existing: Allocation[], academicYear: string, semester: string, course: string,
  fallback: { classSize: number; roomType: ScheduleInput["demands"][number]["roomType"]; lecturer?: string }) {
  const sections = existing.filter((allocation) =>
    allocation.academicYear === academicYear && allocation.semester === semester
    && allocation.course === course && allocation.studentIds?.length);
  const section = sections[0];
  const lecturers = [...new Set(sections.map((allocation) => allocation.lecturer).filter((lecturer) =>
    lecturer && !lecturer.toLowerCase().startsWith(unassignedLecturerPrefix.toLowerCase())))];
  return {
    classSize: fallback.classSize,
    roomType: teachingTypes.find((type) => type === section?.roomType) ?? fallback.roomType,
    lecturer: lecturers.length === 1 ? lecturers[0] : fallback.lecturer,
  };
}

function prepareSchoolPlan(
  input: Omit<ScheduleInput, "demands"> & { demands: ScheduleInput["demands"]; startsOn: string; endsOn: string },
  rooms: TeachingRoom[],
  roster: ReadonlyMap<string, readonly string[]>,
  assigned: Map<string, Set<string>>,
): { input: PlanningInput } | { error: string } {
  const expandedDemands: PlanningInput["demands"] = [];
  const plannedStudents = new Map([...assigned].map(([course, students]) => [course, new Set(students)]));
  for (const [index, demand] of input.demands.entries()) {
    let remaining: number;
    do {
      const expanded = expandEnrollmentDemands({ academicYear: input.academicYear, semester: input.semester, demands: [demand] }, rooms, roster, plannedStudents);
      if ("error" in expanded) {
        if (expanded.error === "All students in these requirements are already assigned to sections.") break;
        return { error: `${demand.cohort}: ${expanded.error}` };
      }
      const courseStudents = plannedStudents.get(demand.course) ?? new Set<string>();
      for (const row of expanded.input.demands) {
        expandedDemands.push({ ...row, sourceDemandIndex: index });
        for (const student of row.studentIds ?? []) courseStudents.add(student);
      }
      plannedStudents.set(demand.course, courseStudents);
      remaining = expanded.deferredSections;
    } while (remaining > 0);
  }
  if (!expandedDemands.length) return { error: "All students in these requirements are already assigned to sections." };
  return { input: {
    academicYear: input.academicYear, semester: input.semester,
    startsOn: input.startsOn, endsOn: input.endsOn, demands: expandedDemands,
  } };
}

const schoolSearchOptions = {
  beamWidth: 1, candidateLimit: 1, roomLimit: 12, maxEvaluations: 5_000_000,
  maxDurationMs: 120_000, firstFit: true, repairConflicts: true, timetablePriority: true,
} as const;

export type SchoolScheduleProgress = ScheduleProgress & { pass: 1 | 2 };

export function planPreparedSchoolSchedule(
  input: PlanningInput,
  rooms: TeachingRoom[],
  existing: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
): ScheduleResult {
  const roomFirst = generateSchedule(input, rooms, existing, bookings, assessmentWindows, {
    ...schoolSearchOptions, priority: "room",
  });
  const conflictFirst = roomFirst.unscheduled.length
    ? generateSchedule(input, rooms, existing, bookings, assessmentWindows, {
      ...schoolSearchOptions, priority: "conflict",
    })
    : roomFirst;
  const result = conflictFirst.unscheduled.length < roomFirst.unscheduled.length ? conflictFirst : roomFirst;
  if (result !== roomFirst) {
    result.warnings.push("The conflict-first planning strategy found more conflict-free slots than the room-first strategy.");
  }
  return result;
}

export function planSchoolSchedule(
  input: Omit<ScheduleInput, "demands"> & { demands: ScheduleInput["demands"]; startsOn: string; endsOn: string },
  rooms: TeachingRoom[],
  existing: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
  roster: ReadonlyMap<string, readonly string[]>,
  assigned: Map<string, Set<string>>,
): { result: ScheduleResult } | { error: string } {
  const prepared = prepareSchoolPlan(input, rooms, roster, assigned);
  if ("error" in prepared) return prepared;
  return { result: planPreparedSchoolSchedule(prepared.input, rooms, existing, bookings, assessmentWindows) };
}

export async function planSchoolScheduleAsync(
  input: Omit<ScheduleInput, "demands"> & { demands: ScheduleInput["demands"]; startsOn: string; endsOn: string },
  rooms: TeachingRoom[],
  existing: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
  roster: ReadonlyMap<string, readonly string[]>,
  assigned: Map<string, Set<string>>,
  onProgress?: (progress: SchoolScheduleProgress) => void | Promise<void>,
): Promise<{ result: ScheduleResult } | { error: string }> {
  const prepared = prepareSchoolPlan(input, rooms, roster, assigned);
  if ("error" in prepared) return prepared;
  const roomFirst = await generateScheduleAsync(prepared.input, rooms, existing, bookings, assessmentWindows, {
    ...schoolSearchOptions, priority: "room",
  }, async (progress) => onProgress?.({ ...progress, pass: 1 }));
  const conflictFirst = roomFirst.unscheduled.length
    ? await generateScheduleAsync(prepared.input, rooms, existing, bookings, assessmentWindows, {
      ...schoolSearchOptions, priority: "conflict",
    }, async (progress) => onProgress?.({ ...progress, pass: 2 }))
    : roomFirst;
  const result = conflictFirst.unscheduled.length < roomFirst.unscheduled.length ? conflictFirst : roomFirst;
  if (result !== roomFirst) {
    result.warnings.push("The conflict-first planning strategy found more conflict-free slots than the room-first strategy.");
  }
  return { result };
}
