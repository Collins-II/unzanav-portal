import { z } from "zod";
import { campusFor, campuses, insideCampus } from "./geography.ts";
import { resourceSchemas } from "./policy.ts";

export const MAX_LOCATION_IMPORT_BYTES = 2 * 1024 * 1024;
export const MAX_LOCATION_IMPORT_RECORDS = 500;

export const locationFileSchema = z.object({
  source: z.string().trim().min(1).max(500),
  locations: z.array(resourceSchemas.rooms).min(1).max(MAX_LOCATION_IMPORT_RECORDS),
}).strict().superRefine((file, context) => {
  const codes = new Set<string>();
  file.locations.forEach((location, index) => {
    if (codes.has(location.code)) {
      context.addIssue({ code: "custom", path: ["locations", index, "code"], message: "Duplicate location code in file." });
    }
    codes.add(location.code);
  });
});

export const locationImportSchema = z.object({
  campusId: z.enum(["main", "ridgeway"]),
  file: locationFileSchema,
}).strict().superRefine(({ campusId, file }, context) => {
  const campus = campuses.find((item) => item.id === campusId)!;
  file.locations.forEach((location, index) => {
    if (!insideCampus(location, campus)) {
      context.addIssue({ code: "custom", path: ["file", "locations", index], message: "Location is outside the selected campus." });
    }
  });
});

export function locationNameKey(name: string) {
  return name.trim().replace(/\s+/g, " ").toLocaleLowerCase("en");
}

type Location = z.output<typeof resourceSchemas.rooms>;
type ExistingLocation = { code: string; name: string; latitude?: number | null; longitude?: number | null; location?: { coordinates?: number[] | null } | null };

export function planLocationImport(campusId: "main" | "ridgeway", locations: Location[], existing: ExistingLocation[]) {
  const codes = new Set(existing.map((room) => room.code.toUpperCase()));
  const names = new Set(existing.filter((room) => {
    const point = typeof room.latitude === "number" && typeof room.longitude === "number"
      ? { latitude: room.latitude, longitude: room.longitude }
      : room.location?.coordinates?.length === 2
        ? { latitude: room.location.coordinates[1], longitude: room.location.coordinates[0] } : null;
    const locationCampus = point ? campusFor(point) : undefined;
    return !locationCampus || locationCampus.id === campusId;
  }).map((room) => locationNameKey(room.name)));
  const skipped: { code: string; name: string; reason: string }[] = [];
  const create = locations.filter((location) => {
    const reason = codes.has(location.code) ? "Existing code" : names.has(locationNameKey(location.name)) ? "Existing name on campus or unlocated record" : "";
    if (reason) skipped.push({ code: location.code, name: location.name, reason });
    return !reason;
  });
  return { create, skipped };
}
