import { requireStaff } from "@/lib/server/auth";
import { handler, rateLimit, readJson } from "@/lib/server/http";
import { schoolScheduleInput } from "@/lib/campus/school-scheduler-policy";
import { previewSchoolSchedule } from "@/lib/campus/schedule-service";

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`schedule:${staff.id}`, 10, 60000);
  return previewSchoolSchedule(staff.id, schoolScheduleInput.parse(await readJson(request)));
});
