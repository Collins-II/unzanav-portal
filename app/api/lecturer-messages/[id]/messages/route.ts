import { LecturerConversation, LecturerMessage } from "@/lib/campus/models";
import { canAccessLecturerConversation, lecturerMessageInput } from "@/lib/campus/lecturer-messaging";
import { requireAccount } from "@/lib/server/auth";
import { audit } from "@/lib/server/data";
import { handler, HttpError, readJson, rateLimit, requireObjectId } from "@/lib/server/http";

type Context = { params: Promise<{ id: string }> };

export const POST = handler(async (request: Request, { params }: Context) => {
  const me = await requireAccount();
  rateLimit(`lecturer-message:reply:${me.id}`, 30, 60_000);
  const id = requireObjectId((await params).id, "conversation");
  const { body } = lecturerMessageInput.parse(await readJson(request));
  const conversation = await LecturerConversation.findById(id).select("lecturer");
  if (!conversation) throw new HttpError(404, "This conversation could not be found.");
  if (!canAccessLecturerConversation(me.role, me.id, String(conversation.lecturer))) throw new HttpError(404, "This conversation could not be found.");

  const message = await LecturerMessage.create({
    conversationId: conversation._id,
    senderId: me.id,
    senderRole: me.role === "lecturer" ? "lecturer" : "staff",
    authorName: me.name,
    body,
  });
  await LecturerConversation.updateOne(
    { _id: conversation._id },
    {
      $set: { status: "open", lastMessageAt: new Date(), preview: body },
      $inc: me.role === "lecturer" ? { unreadByStaff: 1 } : { unreadByLecturer: 1 },
    },
  );
  await audit(me, "lecturer-message.reply", "Replied to a campus message conversation", "lecturer-conversation", id);
  return {
    id: message._id.toString(),
    senderRole: message.senderRole,
    authorName: message.authorName,
    body: message.body,
    createdAt: new Date(message.createdAt).toISOString(),
  };
});
