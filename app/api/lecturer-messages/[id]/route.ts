import { LecturerConversation, LecturerMessage } from "@/lib/campus/models";
import { canAccessLecturerConversation, lecturerConversationStatusInput, toLecturerConversationSummary } from "@/lib/campus/lecturer-messaging";
import { requireAccount, requireStaff } from "@/lib/server/auth";
import { audit } from "@/lib/server/data";
import { handler, HttpError, readJson, requireObjectId } from "@/lib/server/http";

type Context = { params: Promise<{ id: string }> };

export const GET = handler(async (_request: Request, { params }: Context) => {
  const me = await requireAccount();
  const id = requireObjectId((await params).id, "conversation");
  const existing = await LecturerConversation.findById(id).select("lecturer").lean();
  if (!existing) throw new HttpError(404, "This conversation could not be found.");
  const lecturerId = String(existing.lecturer);
  if (!canAccessLecturerConversation(me.role, me.id, lecturerId)) throw new HttpError(404, "This conversation could not be found.");
  await LecturerConversation.updateOne({ _id: id }, me.role === "lecturer" ? { $set: { unreadByLecturer: 0 } } : { $set: { unreadByStaff: 0 } });
  const conversation = await LecturerConversation.findById(id).populate("lecturer", "name email").lean();
  if (!conversation) throw new HttpError(404, "This conversation could not be found.");
  const messages = await LecturerMessage.find({ conversationId: id }).sort({ createdAt: 1 }).lean();
  return {
    conversation: toLecturerConversationSummary(conversation as unknown as Parameters<typeof toLecturerConversationSummary>[0], me.role),
    messages: messages.map((message) => ({
      id: message._id.toString(),
      senderRole: message.senderRole,
      authorName: message.authorName,
      body: message.body,
      createdAt: new Date(message.createdAt).toISOString(),
    })),
  };
});

export const PATCH = handler(async (request: Request, { params }: Context) => {
  const me = await requireStaff();
  const id = requireObjectId((await params).id, "conversation");
  const { status } = lecturerConversationStatusInput.parse(await readJson(request));
  const conversation = await LecturerConversation.findByIdAndUpdate(id, { status }, { new: true });
  if (!conversation) throw new HttpError(404, "This conversation could not be found.");
  await audit(me, "lecturer-message.status", `Marked campus conversation "${conversation.subject}" as ${status}`, "lecturer-conversation", id);
  return { ok: true, status };
});
