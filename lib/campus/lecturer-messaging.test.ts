import assert from "node:assert/strict";
import test from "node:test";
import { canAccessLecturerConversation, lecturerConversationInput, lecturerMessageInput } from "./lecturer-messaging.ts";

test("lecturer conversation creation validates recipients, subjects, and message bodies", () => {
  const valid = { lecturerId: "0123456789abcdef01234567", subject: "Timetable question", body: "Could you clarify the schedule?" };
  assert.equal(lecturerConversationInput.safeParse(valid).success, true);
  assert.equal(lecturerConversationInput.safeParse({ subject: valid.subject, body: valid.body }).success, true);
  assert.equal(lecturerConversationInput.safeParse({ ...valid, lecturerId: "invalid" }).success, false);
  assert.equal(lecturerConversationInput.safeParse({ ...valid, subject: "No" }).success, false);
  assert.equal(lecturerConversationInput.safeParse({ ...valid, body: " " }).success, false);
  assert.equal(lecturerMessageInput.safeParse({ body: "x".repeat(4001) }).success, false);
});

test("lecturers can access only their own conversations while staff can respond", () => {
  assert.equal(canAccessLecturerConversation("lecturer", "lecturer-1", "lecturer-1"), true);
  assert.equal(canAccessLecturerConversation("lecturer", "lecturer-1", "lecturer-2"), false);
  assert.equal(canAccessLecturerConversation("staff", "staff-1", "lecturer-2"), true);
});
