import { z } from "zod";
import type { Role } from "@/lib/domain";

const objectId = z.string().regex(/^[a-f\d]{24}$/i, "Enter a valid lecturer account.");
const messageBody = z.string().trim().min(1, "Message cannot be empty.").max(4000);

export const lecturerConversationInput = z.object({
  lecturerId: objectId.optional(),
  subject: z.string().trim().min(3).max(120),
  body: messageBody,
});

export const lecturerMessageInput = z.object({ body: messageBody });
export const lecturerConversationStatusInput = z.object({ status: z.enum(["open", "closed"]) });

export function canAccessLecturerConversation(role: Role, userId: string, lecturerId: string) {
  return role !== "lecturer" || userId === lecturerId;
}

type IdLike = { toString(): string };
export type LecturerConversationRecord = {
  _id: IdLike;
  lecturer: { _id: IdLike; name: string; email: string };
  subject: string;
  status: "open" | "closed";
  unreadByStaff: number;
  unreadByLecturer: number;
  lastMessageAt: Date;
  preview: string;
};

export function toLecturerConversationSummary(doc: LecturerConversationRecord, role: Role) {
  return {
    id: doc._id.toString(),
    lecturer: { id: doc.lecturer._id.toString(), name: doc.lecturer.name, email: doc.lecturer.email },
    subject: doc.subject,
    status: doc.status,
    unread: role === "lecturer" ? doc.unreadByLecturer : doc.unreadByStaff,
    lastMessageAt: new Date(doc.lastMessageAt).toISOString(),
    preview: doc.preview,
  };
}
