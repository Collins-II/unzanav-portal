import { z } from "zod";
import { AcademicTerm } from "@/lib/campus/models";
import { roomTransaction } from "@/lib/campus/service";
import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, readJson } from "@/lib/server/http";

const schema = z.object({
  academicYear: z.string().trim().min(1).max(30), semester: z.string().trim().min(1).max(30),
  startsOn: z.iso.date(), endsOn: z.iso.date(),
}).strict().refine((value) => value.startsOn <= value.endsOn, "Term end must not precede its start.");

export const GET = handler(async () => {
  await requireStaff("admin");
  return { terms: await AcademicTerm.find().sort({ startsOn: -1 }).limit(100).lean() };
});

export const POST = handler(async (request: Request) => {
  await requireStaff("admin");
  const input = schema.parse(await readJson(request));
  return roomTransaction([], async (session) => {
    if (await AcademicTerm.exists({ academicYear: input.academicYear, semester: input.semester }).session(session)) {
      throw new HttpError(409, "This academic term already exists. Its dates cannot be changed after creation.");
    }
    const [term] = await AcademicTerm.create([input], { session });
    return { term };
  });
});
