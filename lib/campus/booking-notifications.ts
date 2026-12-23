import type { ClientSession } from "mongoose";
import { Notification } from "./models";

type BookingNotificationInput = {
  bookingId: unknown;
  studentId: unknown;
  roomId: unknown;
  roomName: string;
  startTime: Date;
  endTime: Date;
};

const expiresAt = () => new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
const campusDate = (date: Date) => date.toLocaleString("en-ZM", {
  timeZone: "Africa/Lusaka",
  dateStyle: "medium",
  timeStyle: "short",
});

export async function notifyBookingConfirmed(
  input: BookingNotificationInput,
  session: ClientSession,
) {
  await Notification.create([{
    user: input.studentId,
    type: "booking_confirmed",
    priority: "high",
    title: "Booking Confirmed",
    message: `Your booking for ${input.roomName} is confirmed.`,
    description: `${campusDate(input.startTime)} to ${campusDate(input.endTime)} (Africa/Lusaka)`,
    actionUrl: `/booking/${String(input.bookingId)}`,
    actionLabel: "View Booking",
    relatedId: { bookingId: input.bookingId, roomId: input.roomId },
    metadata: { bookingStatus: "confirmed" },
    expiresAt: expiresAt(),
  }], { session });
}

export async function notifyBookingCancelled(
  input: BookingNotificationInput,
  reason: "student_cancelled" | "staff_cancelled" | "timetable_conflict",
  session: ClientSession,
) {
  const message = reason === "timetable_conflict"
    ? "A published class now takes priority, so the room could not remain reserved."
    : reason === "student_cancelled"
      ? "The room reservation has been cancelled."
      : "Campus staff cancelled this room reservation.";

  await Notification.create([{
    user: input.studentId,
    type: "booking_cancelled",
    priority: "high",
    title: "Booking Cancelled",
    message: `Your booking for ${input.roomName} has been cancelled.`,
    description: message,
    actionUrl: `/booking/${String(input.bookingId)}`,
    actionLabel: "View Details",
    relatedId: { bookingId: input.bookingId, roomId: input.roomId },
    metadata: { bookingStatus: "cancelled", cancellationReason: reason },
    expiresAt: expiresAt(),
  }], { session });
}
