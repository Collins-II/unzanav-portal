import { Staff } from "@/lib/database/models";
import { LecturerConversation, LecturerMessage } from "@/lib/campus/models";
import { canAccessLecturerConversation, lecturerConversationInput, toLecturerConversationSummary } from "@/lib/campus/lecturer-messaging";
import { requireAccount } from "@/lib/server/auth";
import { audit } from "@/lib/server/data";
import { handler, HttpError, readJson, rateLimit, requireObjectId } from "@/lib/server/http";

export const GET = handler(async () => {
  const me = await requireAccount();
  const conversations = await LecturerConversation.find(me.role === "lecturer" ? { lecturer: me.id } : {})
    .populate("lecturer", "name email")
    .sort({ lastMessageAt: -1 })
    .limit(300)
    .lean();
  const lecturers = me.role === "lecturer" ? [] : await Staff.find({ role: "lecturer", active: true }).select("name email").sort({ name: 1 }).lean();
  return {
    conversations: conversations.map((item) => toLecturerConversationSummary(item as unknown as Parameters<typeof toLecturerConversationSummary>[0], me.role)),
    lecturers: lecturers.map((item) => ({ id: item._id.toString(), name: item.name, email: item.email })),
  };
});

export const POST = handler(async (request: Request) => {
  const me = await requireAccount();
  rateLimit(`lecturer-message:create:${me.id}`, 20, 60_000);
  const input = lecturerConversationInput.parse(await readJson(request));
  const lecturerId = me.role === "lecturer" ? me.id : input.lecturerId;
  if (!lecturerId) throw new HttpError(422, "Choose a lecturer for this message.");
  requireObjectId(lecturerId, "lecturer account");
  if (!canAccessLecturerConversation(me.role, me.id, lecturerId)) throw new HttpError(403, "You can only create conversations for your own account.");
  const lecturer = await Staff.findOne({ _id: lecturerId, role: "lecturer", active: true }).select("_id");
  if (!lecturer) throw new HttpError(404, "This lecturer account could not be found.");

  const conversation = await LecturerConversation.create({
    lecturer: lecturer._id,
    subject: input.subject,
    lastMessageAt: new Date(),
    preview: input.body,
    unreadByStaff: me.role === "lecturer" ? 1 : 0,
    unreadByLecturer: me.role === "lecturer" ? 0 : 1,
  });
  try {
    await LecturerMessage.create({
      conversationId: conversation._id,
      senderId: me.id,
      senderRole: me.role === "lecturer" ? "lecturer" : "staff",
      authorName: me.name,
      body: input.body,
    });
  } catch (error) {
    await LecturerConversation.deleteOne({ _id: conversation._id });
    throw error;
  }
  await audit(me, "lecturer-message.create", "Started a campus message conversation", "lecturer-conversation", conversation._id.toString());
  const result = await LecturerConversation.findById(conversation._id).populate("lecturer", "name email").lean();
  if (!result) throw new HttpError(500, "The conversation was created but could not be loaded.");
  return toLecturerConversationSummary(result as unknown as Parameters<typeof toLecturerConversationSummary>[0], me.role);
});
