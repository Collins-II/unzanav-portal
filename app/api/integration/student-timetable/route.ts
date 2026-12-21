import { z } from "zod";
import { Announcement, Department, Timetable } from "@/lib/campus/models";
import { activeStudent, requireIntegration } from "@/lib/campus/service";
import { handler } from "@/lib/server/http";

export const dynamic = "force-dynamic";
export const GET = handler(async (request: Request) => {
  requireIntegration(request);
  const studentId = z.string().trim().min(1).max(100).parse(new URL(request.url).searchParams.get("studentId"));
  const student = await activeStudent(studentId);
  await student.populate([
    { path: "mainCourse", select: "code title" },
    { path: "electiveCourses", select: "code title" },
  ]);
  const timetable = await Timetable.find({ status: "published", studentIds: student._id })
    .populate("department", "code name").populate("course", "code title").populate("room", "name building")
    .sort({ dayOfWeek: 1, startTime: 1 }).lean();
  const [departments, announcements] = await Promise.all([
    Department.find().select("code name").sort({ code: 1 }).lean(),
    Announcement.find({ status: "published" }).select("title message priority createdAt").sort({ createdAt: -1 }).lean(),
  ]);
  return {
    timetable, departments, announcements,
    courseSelection: {
      mainCourse: student.mainCourse ?? null,
      electiveCourses: Array.isArray(student.electiveCourses) ? student.electiveCourses : [],
    },
  };
});
