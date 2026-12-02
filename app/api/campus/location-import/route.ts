import { requireStaff } from "@/lib/server/auth";
import { handler, HttpError, rateLimit } from "@/lib/server/http";
import { locationImportSchema, MAX_LOCATION_IMPORT_BYTES, planLocationImport } from "@/lib/campus/location-import";
import { Room } from "@/lib/campus/models";
import { roomTransaction } from "@/lib/campus/service";

export const runtime = "nodejs";

export const POST = handler(async (request: Request) => {
  const staff = await requireStaff("admin");
  rateLimit(`campus-location-import:${staff.id}`, 20, 60_000);
  if (!request.body) throw new HttpError(400, "A JSON import file is required.");
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let text = "", size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_LOCATION_IMPORT_BYTES) {
      await reader.cancel();
      throw new HttpError(413, "The import exceeds the 2 MiB limit.");
    }
    text += decoder.decode(value, { stream: true });
  }
  text += decoder.decode();
  let raw: unknown;
  try { raw = JSON.parse(text); }
  catch { throw new HttpError(400, "The import must be valid JSON."); }
  const { campusId, file } = locationImportSchema.parse(raw);
  return roomTransaction([], async (session) => {
    const existing = await Room.find().select("code name latitude longitude location").session(session).lean();
    const { create, skipped } = planLocationImport(campusId, file.locations, existing);
    if (create.length) {
      await Room.insertMany(create.map((location) => ({
        ...location,
        category: location.spaceType === "lecture_room" ? "lecture_hall" : location.spaceType,
        location: { type: "Point", coordinates: [location.longitude, location.latitude] },
      })), { session });
    }
    return { created: create.length, skipped };
  });
});
