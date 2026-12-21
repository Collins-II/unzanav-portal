import { expandEnrollmentDemands, generateSchedule, teachingTypes, type Allocation, type AssessmentWindow, type PlanningInput, type ReservedSlot, type ScheduleInput, type ScheduleResult, type TeachingRoom } from "./scheduler.ts";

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

export function planSchoolSchedule(
  input: Omit<ScheduleInput, "demands"> & { demands: ScheduleInput["demands"]; startsOn: string; endsOn: string },
  rooms: TeachingRoom[],
  existing: Allocation[],
  bookings: ReservedSlot[],
  assessmentWindows: AssessmentWindow[],
  roster: ReadonlyMap<string, readonly string[]>,
  assigned: Map<string, Set<string>>,
): { result: ScheduleResult } | { error: string } {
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
  const planningInput = {
    academicYear: input.academicYear, semester: input.semester,
    startsOn: input.startsOn, endsOn: input.endsOn, demands: expandedDemands,
  };
  const searchOptions = {
    beamWidth: 8, candidateLimit: 4, maxEvaluations: 1_000_000,
    repairConflicts: true, timetablePriority: true,
  };
  const roomFirst = generateSchedule(planningInput, rooms, existing, bookings, assessmentWindows, {
    ...searchOptions, priority: "room",
  });
  const conflictFirst = roomFirst.unscheduled.length
    ? generateSchedule(planningInput, rooms, existing, bookings, assessmentWindows, {
      ...searchOptions, priority: "conflict",
    })
    : roomFirst;
  const result = conflictFirst.unscheduled.length < roomFirst.unscheduled.length ? conflictFirst : roomFirst;
  if (result !== roomFirst) {
    result.warnings.push("The conflict-first planning strategy found more conflict-free slots than the room-first strategy.");
  }
  return { result };
}
