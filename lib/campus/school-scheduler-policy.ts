import { z } from "zod";
import { teachingTypes } from "./scheduler.ts";

export const schoolScheduleInput = z.object({
  academicYear: z.string().trim().min(1).max(30),
  semester: z.string().trim().min(1).max(30),
  classSize: z.number().int().min(1).max(10000),
  weeklySessions: z.number().int().min(1).max(5),
  durationMinutes: z.number().int().min(30).max(240).multipleOf(30),
  roomType: z.enum(teachingTypes),
}).strict();
