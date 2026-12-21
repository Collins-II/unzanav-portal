import { handler } from "@/lib/server/http";
import { connectToDatabase } from "@/lib/database";
import { requireIntegration } from "@/lib/campus/service";
import { Programme } from "@/lib/campus/models";

export const GET = handler(async (request: Request) => {
  requireIntegration(request);
  await connectToDatabase();
  const programmes = await Programme.find().populate("department", "code name").populate("courses", "code title")
    .select("code name department campus courses").sort({ name: 1 }).lean();
  return { programmes: programmes.map((programme) => ({ ...programme, courses: Array.isArray(programme.courses) ? programme.courses : [] })) };
});
