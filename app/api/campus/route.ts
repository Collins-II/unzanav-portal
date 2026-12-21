import { requireStaff } from "@/lib/server/auth";
import { handler } from "@/lib/server/http";
import { Announcement, Booking, Course, Department, Programme, Room, Student, Timetable } from "@/lib/campus/models";

export const dynamic = "force-dynamic";
export const GET = handler(async (request: Request) => {
  const staff = await requireStaff();
  if (new URL(request.url).searchParams.get("view") === "assessment") {
    const [rooms, courses, programmes] = await Promise.all([
      Room.find().select("code name").sort({ code: 1 }).lean(),
      Course.find().select("code title").sort({ code: 1 }).lean(),
      Programme.find().select("code name").sort({ code: 1 }).lean(),
    ]);
    return { staff, rooms, courses, programmes };
  }
  const [rooms, departments, courses, timetable, announcements, students, bookings, programmes] = await Promise.all([
    Room.find().sort({ code: 1 }).lean(),
    Department.find().sort({ code: 1 }).lean(),
    Course.find().populate("department", "code name").sort({ code: 1 }).lean(),
    Timetable.find().select("+studentIds").populate("department", "code name").populate("course", "code title").populate("room", "name code building spaceType latitude longitude").sort({ academicYear: 1, semester: 1, dayOfWeek: 1, startTime: 1 }).lean(),
    Announcement.find().sort({ createdAt: -1 }).lean(),
    Student.find({ role: "student" }).select("studentId name email department program campus year phone status loginDisabled passwordSetupRequired alumniVerified mainCourse electiveCourses")
      .populate("mainCourse", "code title").populate("electiveCourses", "code title").sort({ studentId: 1 }).lean(),
    Booking.find().populate("user", "studentId name").populate("room", "name code building").sort({ startTime: -1 }).lean(),
    Programme.find().populate("department", "code name").populate("courses", "code title").sort({ code: 1 }).lean(),
  ]);
  return {
    staff, rooms, departments, courses, timetable, announcements, bookings,
    students: students.map((student) => ({
      ...student,
      mainCourse: student.mainCourse ?? null,
      electiveCourses: Array.isArray(student.electiveCourses) ? student.electiveCourses : [],
    })),
    programmes: programmes.map((programme) => ({
      ...programme,
      courses: Array.isArray(programme.courses) ? programme.courses : [],
    })),
    integrationConfigured: Boolean(process.env.STUDENT_APP_API_KEY),
  };
});
