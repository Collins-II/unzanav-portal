import { z } from "zod";

const text = (max: number) => z.string().trim().min(1).max(max);
const httpsUrl = z.string().trim().max(2048).url().refine(value => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password;
  } catch {
    return false;
  }
}, "Use an HTTPS URL without embedded credentials.");
const common = {
  title: text(200),
  description: text(5000),
  status: z.enum(["draft", "published", "archived"]),
};
const date = z.iso.datetime().refine(value => Number.isFinite(Date.parse(value)), "Invalid date.");

export const contentSchema = z.discriminatedUnion("kind", [
  z.object({ ...common, kind: z.literal("graduate"), organization: text(160), eligibility: text(2000), url: httpsUrl, deadline: date }),
  z.object({ ...common, kind: z.literal("bursary"), organization: text(160), eligibility: text(2000), url: httpsUrl, deadline: date }),
  z.object({ ...common, kind: z.literal("resource"), courseCode: text(40), courseName: text(200), url: httpsUrl }),
  z.object({ ...common, kind: z.literal("sponsorship"), company: z.string().regex(/^[a-f\d]{24}$/i), placement: z.enum(["wayfinding", "timetable", "notices"]), startsAt: date, endsAt: date })
    .refine(value => new Date(value.startsAt) < new Date(value.endsAt), { message: "End must be after start.", path: ["endsAt"] }),
]);

export type ContentInput = z.infer<typeof contentSchema>;
