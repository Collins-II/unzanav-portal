export const campusSections = ["overview", "rooms", "departments", "programmes", "courses", "timetable", "announcements", "students", "bookings"] as const;
export type CampusSection = (typeof campusSections)[number];

export function campusSection(value?: string): CampusSection {
  return campusSections.find((section) => section === value) ?? "overview";
}

export function sectionHref(section: CampusSection) {
  return section === "overview" ? "/" : `/?section=${section}`;
}

export const academicTabs = ["enrollments", "results", "averages"] as const;
export type AcademicTab = (typeof academicTabs)[number];

export function academicTab(value?: string): AcademicTab {
  return academicTabs.find((tab) => tab === value) ?? "enrollments";
}
