import { requireStaff } from "@/lib/server/auth";
import { handler, rateLimit, readJson } from "@/lib/server/http";
import { schoolScheduleInput } from "@/lib/campus/school-scheduler-policy";
import { getSchoolScheduleJob, runSchoolScheduleJob, startSchoolScheduleJob } from "@/lib/campus/schedule-service";
import { after } from "next/server";
import { objectId } from "@/lib/campus/policy";

export const maxDuration = 300;

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`schedule:${staff.id}`, 10, 60000);
  const input = schoolScheduleInput.parse(await readJson(request));
  const result = await startSchoolScheduleJob(staff.id, input);
  after(() => runSchoolScheduleJob(staff.id, result.jobId));
  return { status: "queued" as const, ...result };
});

export const GET = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  const jobId = objectId.parse(new URL(request.url).searchParams.get("jobId"));
  return getSchoolScheduleJob(staff.id, jobId);
});
