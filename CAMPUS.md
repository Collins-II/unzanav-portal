# UNZA campus administration

The active `/` workspace manages campus locations (including map coordinates), schools, study programmes, courses, recurring teaching allocations, announcements, student accounts and room-booking approvals. The navy/blue dashboard replaces the dealership shell. Legacy dealership files/endpoints remain for compatibility, but are not used by the campus workspace.

## Configuration

Run `npm run dev` on port **3001**; the student application runs on **3000**. Local development currently uses `http://localhost:3000`, not HTTPS. Set `NEXT_PUBLIC_CLIENT_URL` to the actual student URL; use HTTPS in production.

Both apps **must use the same MongoDB cluster and database name**, not merely the same cluster. Set portal `MONGODB_URL` and the student's MongoDB variable to that identical connection URI. Campus collections are explicitly `rooms`, `users`, `bookings`, `departments`, `courses`, `timetableallocations`, and `announcements`. Room documents preserve the student's GeoJSON/latitude/longitude fields. Only `spaceType: "lecture_room"` can be booked.

If the local resolver refuses MongoDB SRV lookups, configure `DNS_SERVERS` with reachable DNS servers. The portal applies this override to MongoDB's promise-based resolver on connection attempts; restart after changing server environment values.

MongoDB must support transactions (Atlas or a replica set). Booking, room, department, course, timetable and import mutations use transactions and a shared `campusschedulelocks` document to prevent concurrent overlapping approvals/requests/publications or invalidated academic references. Pending and confirmed requests both reserve their timeslot. The lock collection is internal and must not be deleted while requests are running.

Set the **same**, high-entropy `STUDENT_APP_API_KEY` in both apps. The student server uses `ADMIN_APP_URL=http://localhost:3001`. Never expose this key via `NEXT_PUBLIC_*` or browser requests.

Portal authentication remains the existing NextAuth credential provider with `Staff` records in the separate `staffs` collection. Existing accounts/password hashes and `admin`/`staff` roles are unchanged. Student credentials use `users.password` (bcrypt), never staff accounts. Existing distinct portal session-cookie naming is preserved; use a different student `NEXTAUTH_SECRET`. Portal `NEXTAUTH_URL=http://localhost:3001`, student `NEXTAUTH_URL=http://localhost:3000`. To bootstrap the first portal administrator only, set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and optionally `ADMIN_NAME`; remove the bootstrap password after login.

The public `/setup` page explains this environment-based process and links to staff sign-in. It never submits passwords, creates accounts, or displays server configuration values. First-administrator credentials use the standard staff validation (including a minimum 10-character password); existing staff accounts are never overwritten by bootstrap configuration.

All staff can view campus records, manage locations/academic information and approve/cancel bookings. Only administrators can create/edit/deactivate student accounts. Students cannot be deleted; deactivation preserves history. Referenced departments, courses and rooms cannot be deleted. Cancel upcoming bookings and unpublish a room's allocations before marking it unavailable.

Restart the development server after changing Mongoose schemas: models are cached within the process. The login page revalidates staff records, so expired/deactivated staff identities cannot cause a dashboard/login redirect loop.

The portal uses patched Next.js 16.4.5 with its matching lint configuration. After framework upgrades, regenerate stale Next-generated type caches before validating. Use `npm audit --omit=dev` for runtime dependencies and `npm audit` for the full toolchain. The current runtime audit is clean; eight moderate development-tool advisories remain in the TypeScript ESLint/minimatch chain. Do not force a framework-incompatible lint-config downgrade to resolve them.

## Room and location picker

Capacity and equipment appear only for lecture rooms, laboratories and seminar rooms. Other location types normalize these properties to zero/empty at the API boundary; their building floor remains editable.

## Programme catalogue and student campus

Administrators manage **Schools** as departments and **Study programmes** as programmes linked to a school, assigning either Great East Road (`main`) or Ridgeway (`ridgeway`). Student registration and staff account saves derive department/campus from the selected programme code; a browser cannot override campus. Programme edits propagate to assigned students atomically. Legacy unknown programmes remain unassigned until staff explicitly select a catalogue entry; no official programme mappings are guessed. Imports remain pending and known programme codes use the catalogue; catalogue changes invalidate previews.

`lib/campus/undergraduate-catalogue.mjs` contains the 12 schools and 111 programmes listed in the 2027 intake advert. Per request, each programme is also represented by one school-linked Courses entry for catalogue/timetable selection. These rows mirror programme titles and are not semester curriculum modules, which the advert does not provide. The advert does not provide campus assignments; the opt-in `scripts/seed-undergraduate-catalogue.mjs` uses Great East Road (`main`) provisionally for newly inserted programmes and preserves existing records. To seed missing schools/programmes, set `RUN_UNDERGRADUATE_CATALOGUE_SEED=1` and run `npm run seed:undergraduate-catalogue`. To add matching Courses rows, set `RUN_UNDERGRADUATE_COURSES_SEED=1` and run `npm run seed:undergraduate-courses`. The scripts read `MONGODB_URL` and optional `DNS_SERVERS` from `.env` and `.env.local`, require MongoDB transactions, and abort on conflicting codes or duplicate matches.

The student registration page loads this catalogue through a server-only integration proxy. Student profiles expose the current database assignment rather than a stale session claim. Programme, department, campus and year changes are administrator-managed; students edit only contact details. Configure programmes before enabling new self-registration.

Administrators can load opt-in age-band analytics from the overview. The report excludes expired consent and inactive students, suppresses groups smaller than 10 and displays counts in ranges of 10; it is not anonymous against all re-identification or differencing attacks and should not be redistributed. Students control consent in the student app; employers cannot access this report. Review legal and data-governance requirements before deployment.

The **Companies & employer accounts** workspace lists accepted applications awaiting internship completion verification. Administrators must independently verify completion with the student and company before confirming; accepting an offer is not evidence that the internship was completed. Confirmation records the staff ID and time and permits the student to submit an anonymous company review. The confirmed tab allows an administrator to revoke confirmation with a reason; the original confirmation, revocation actor, time and reason are retained on the application. Linked reviews remain stored but are hidden from public listings and ratings. Confirming the same application again makes its existing review visible again. A hidden review still occupies the one-review-per-company slot. Lists are paginated in groups of 50.

Administrators can use **Academic records** to import an authoritative UTF-8 CSV with exactly `studentId,cumulativeAverage` as its header and 1–500 rows. Values must be on the 0–5 scale, IDs must uniquely match active student accounts, and duplicates invalidate the entire batch. Existing C.A values are replaced; the source reference, verifying administrator and timestamp are recorded, and the import is committed atomically. Staff must independently verify the file before confirming; this is not an automated verification of the source. Imported records affect matching only when students separately opt in and do not update academic information displayed on profiles. The import needs the same transaction-capable shared database, plus permission to create or verify the unique student-ID index on `academicrecords`.

## Quizzes, tests and exams

Open **Quizzes, tests & exams** from the sidebar. Administrators create drafts and publish scheduled in-person or timed online multiple-choice assessments for an exact programme code and student year. Use the same cohort and lecturer identifiers as timetable allocations. In-person publication checks verified campus rooms, capacity, bookings, existing teaching/assessments and walking changeover time. Published upcoming in-person assessments reserve rooms in both apps and smart timetable previews conservatively treat their weekday as reserved.

Online attempts have server-authoritative opening/closing times, a duration-limited deadline and a single attempt per active authenticated student. Each answer is saved before continuing; expired attempts mark saved answers and unanswered questions receive zero. Refresh finalizes expired attempts. Final submissions cannot be edited. Questions and answer keys never appear before starting, and correct answers are never returned to the student browser. Students receive scores only after the window closes; staff can inspect submitted scores immediately. Started assessments are immutable. This is not a proctoring platform or support for essay/manual marking.

Assessment/programme/room history is protected against destructive reassignment/deletion. Configure and verify real programme mappings and teaching-room inventory before publishing; the system does not invent official campus records.

Maps are restricted to the OpenStreetMap UNZA **Great East Road** and **Ridgeway** campus outlines. Use the campus selector to switch the picker, mapped location table and teaching-room choices. Off-campus map clicks, dragged pins and manual/API coordinates are rejected. Legacy off-campus records remain visible to staff for correction, but are excluded from auto-allocation and student maps. The matching student map supports campus switching, masks surrounding city areas and does not centre on off-campus GPS positions.

Boundary sources: [Great East Road relation 9374733](https://www.openstreetmap.org/relation/9374733) and [Ridgeway way 369606883](https://www.openstreetmap.org/way/369606883), retrieved 2026-11-05. Data is copyright OpenStreetMap contributors under [ODbL](https://www.openstreetmap.org/copyright). These are navigation outlines, not surveyed property boundaries. Keep portal `lib/campus/geography.ts` and student `lib/campus-geography.ts` synchronized when correcting outlines.

Add/edit room dialogs include an OpenStreetMap picker. Click inside the outlined campus to select a point, drag the pin, or use **Set pin to map centre** with the keyboard. New coordinate fields start empty and must be filled before saving. Manual latitude/longitude input remains available if tiles cannot load. Zoom does not change the selected coordinates.

**Use current location** requests device location only when clicked, using browser permission on HTTPS or localhost. It selects coordinates only inside the selected campus and shows reported accuracy for staff verification. Permission denial, unavailable location and timeouts are shown explicitly. Changing campus, saving or closing the modal ignores outstanding location results; no continuous tracking is started.

Room saves persist both latitude/longitude and GeoJSON `[longitude, latitude]`, matching the student map contract. `spaceType` remains authoritative for booking eligibility. Locations on the student app may be cached briefly by its public locations endpoint.

### Temporary location JSON import

Administrators can select **Rooms & locations > Import locations**, download the bundled Great East Road JSON, choose it and review the coordinates and types before clicking **Upload locations**. Imports are atomic and limited to 500 records and 2 MiB. Matching codes and matching names on the selected campus (or on unlocated legacy records) are skipped and reported; existing records are never updated or deleted. Reimporting the same file is safe. Validate any skipped records separately, including existing map pins.

The bundled file is derived from named OpenStreetMap nodes and closed areas and mapped car parks within the campus outline, retrieved 2026-11-24, excluding roads and area labels such as suburbs. OpenStreetMap contributors retain copyright under the [ODbL](https://www.openstreetmap.org/copyright). Coordinates for areas are representative points, not surveyed entrances; feature names and categories are subject to mapper accuracy. Different features may share a name and are retained for review. This is not a guarantee of every label rendered at every zoom level. Review positions and types before importing or navigating. Teaching spaces have unknown capacity and are unavailable for booking until verified and edited. The file's source and individual OpenStreetMap feature references are included in the JSON.

## Smart timetable allocation

Administrators can open **Timetable > Smart auto-allocate**, enter the term and teaching requirements, then generate a preview. Each requirement specifies department/course, a consistent cohort and lecturer identifier, campus, class size, new weekly sessions, duration, room type and required equipment. `weeklySessions` means additional sessions to create in this batch, not a replacement total: enter only sessions not already scheduled. Available lecture rooms, laboratories and seminar rooms are eligible only with valid campus coordinates, sufficient capacity and matching equipment. No room inventory is fabricated.

The planner uses Monday-Friday **08:00-17:00**, excludes lunch **12:00-13:00**, searches 30-minute starts, and spreads each course/cohort's weekly sessions onto different days. It rejects room, lecturer and cohort overlaps and future pending/confirmed booking conflicts. Cohorts are department-scoped; lecturer and cohort identifiers are whitespace/case normalized. Use consistent identifiers for the same people.

Travel is a conservative estimate: `ceil(straight-line metres * 1.4 / 72) + 5` minutes, corresponding to 1.2 m/s walking plus a five-minute changeover. Same-room transitions also need five minutes. Cross-campus movements require the full estimate, not a short classroom buffer. Missing coordinates never silently become zero travel. This is **not** an accessibility-aware pedestrian routing model or shuttle timetable: verify actual routes, access constraints and travel allowances before publication.

The deterministic bounded beam search prioritizes constrained classes, then minimizes estimated movement, uneven daily load and wasted room capacity. It accepts at most **40 requirements / 80 sessions**, retains up to 16 search states and stops evaluating new candidates at 500,000 evaluations. It reports unallocated sessions and search-budget exhaustion; it does not claim mathematical optimality or prove infeasibility.

Previews expire after 15 minutes and are owner-scoped. Confirmation rechecks the complete room/course/department/timetable/booking snapshot under the shared scheduling transaction lock and atomically saves **drafts only**. Confirmation is idempotent, and stale previews require regeneration. Partial drafts require explicit acceptance. Existing allocations and bookings are never replaced/cancelled by auto-allocation. Review and publish drafts individually; normal publication still cancels overlapping student bookings. Manual publication uses the same overlap/travel/capacity/equipment checks, and room edits cannot invalidate published allocations.

Academic-year/semester labels do not yet include effective date ranges, so existing timetable entries are conservatively considered potentially concurrent across terms. Archive/remove obsolete allocations before planning a new term; do not assume different labels allow overlapping rooms or people.

API: administrator-only `POST /api/campus/auto-allocate` accepts `{ academicYear, semester, demands }`; `PATCH` accepts `{ previewId, allowPartial?: boolean }`. Preview and confirmation are limited to 10 requests/minute/admin/process. Internal previews use the TTL-indexed `campusschedulebatches` collection.

## Demonstration academic data

`scripts/seed-campus-demo.mjs` is explicitly opt-in and idempotent. It creates three labelled `DEMO-*` departments, six labelled courses and six active `DEMO2026*` student accounts with unique generated passwords. Emails use the reserved `example.invalid` domain. It never updates existing accounts/passwords or creates rooms. Identity collisions with unrelated records abort the transaction.

Set `RUN_CAMPUS_DEMO_SEED=1` and `DEMO_CREDENTIALS_FILE` to a private absolute path **outside both source projects**, then run:

```powershell
node --experimental-transform-types --env-file=.env --env-file=.env.local scripts\seed-campus-demo.mjs
```

Credentials are written locally, never printed or committed; an existing output file is not overwritten. Reruns preserve existing passwords and report them as unchanged. Deactivate/reset demo accounts after testing, and keep demo academic data separate from official university records.

## External student and course imports

Administrators can select **Import from API** in **Student accounts** or **Courses**. Enter a dynamic public HTTPS GET URL, optional Bearer token, records-array path, and source-field mapping. A top-level array needs no path; `{ "data": { "students": [...] } }` uses `data.students`. Nested source fields use dot notation, such as `profile.name`. Numbers are converted to text; complex values are rejected.

Student fields: `studentId`, `name`, `email` (required); `department`, `program`, `year`, `phone` (optional). Course fields: `code`, `title`, `department` (all required). Course departments are matched by an existing department **code**, not a provider ID. Create departments first.

The importer previews every mapped row and its create/update/skip action. Existing identifiers are skipped by default; **Update existing** updates mapped profile/course fields. Blank optional mappings preserve existing values. Duplicate identifiers/emails, email ownership collisions, missing departments, and incompatible course department changes reject the batch. No records are deleted.

New student imports are always `pending`, with `passwordSetupRequired: true` and an unknown generated password hash. Set a password in **Edit student account** before activation. Existing passwords, roles, statuses, preferences and history are preserved. External password/status/role fields cannot be mapped. Staff password resets also clear failed-login lockout counters.

Preview data is stored in `campusimportbatches`, scoped to the administrator and expiring after 15 minutes (TTL index). URLs and Bearer tokens are not persisted. Confirmation uses only the preview ID, rechecks references/record versions, and commits the batch atomically. Repeated confirmation is idempotent; stale or expired previews require a new fetch.

Limits: **500 records** and **2 MiB** per response, 5-second DNS resolution and 15-second HTTP timeouts, and 20 preview/confirmation requests per minute per administrator per instance. Use the provider's pagination URL to import another page. Only public HTTPS port 443 endpoints are accepted; private/reserved DNS addresses, embedded URL credentials and redirects are blocked. TLS verification remains enabled. The checked DNS address is pinned to the connection. A provider requiring SSO, custom authentication headers, automatic scheduled sync or private-network access needs a provider-specific integration; this connector does not guess those contracts.

## Student integration API

Every endpoint requires `x-student-app-key`. Responses are uncached JSON. Missing/incorrect keys return 401; missing integration configuration returns 503. Validation errors return 422, conflicts 409, missing resources 404.

* `GET /api/integration/campus`: `{ timetable, announcements, departments }`. Only **published** timetable allocations and announcements are returned. Timetable references populate department (`_id,code,name`), course (`_id,code,title`) and room (`_id,name,building`); timetable fields include academicYear, semester, cohort, lecturer, dayOfWeek (Sunday=0), startTime/endTime (`HH:mm`), notes. Announcements include `_id,title,message,priority,createdAt`; departments include `_id,code,name`.
* `GET /api/integration/bookings?studentId=...`: `{ bookings }` for that active student, with populated rooms.
* `POST /api/integration/bookings`: `{ studentId, roomId, purpose, title, attendees, startTime, endTime, tutorialGroup?, conversationId? }` → `{ booking }`, status `pending`. Dates must be ISO datetimes with timezone. Purpose is exactly `Tutorial Group` or `Event`. Tutorial details require `{groupName,courseCode,topic,leaderName}`.
* `PATCH /api/integration/bookings/:id`: `{ studentId }` (the student's existing delete/cancel contract) or `{studentId,status:"cancelled"}` cancels. Otherwise submit the full POST fields to request changes; status resets to `pending`. Ownership is checked. Cancelled bookings cannot be edited; an attached Study Circle cannot be changed.

Bookings require active students, an available lecture room, capacity sufficient for attendees, at least 48 hours' notice for tutorials, and 7–14 days' notice for events (inclusive). Campus hours are 07:00–21:00 **Africa/Lusaka**, on one local calendar day. They cannot overlap pending/confirmed bookings or published recurring teaching allocations. Adjacent timeslots are allowed. Staff approval rechecks availability, capacity and conflicts without applying a new request-notice window.

Publishing a timetable allocation rejects room, lecturer or cohort clashes and automatically cancels conflicting upcoming student bookings with `cancellationReason: "timetable_conflict"`. Staff cancellations use `"staff_cancelled"`; students use `"student_cancelled"`. The student app reads shared bookings directly, so status changes are immediately reflected.

## Staff API

`GET /api/campus` returns workspace records and the staff identity. `POST/PATCH /api/campus/{rooms|departments|courses|timetable|announcements|students}` creates/updates a validated record (PATCH includes `_id`). `DELETE` on that route takes `?id=...` and enforces reference protection. `PATCH /api/campus/bookings/:id` accepts `{status:"confirmed"|"cancelled"}`. All staff routes revalidate the session and active staff account; student mutation routes additionally require admin.

* `POST /api/campus/imports` (admin): `{resource:"students"|"courses",url,token?,recordsPath?,mapping,updateExisting?}` returns `{previewId,expiresAt,counts,rows}`. Each preview row includes `identity`, `label`, `action`, and mapped `values`.
* `PATCH /api/campus/imports` (admin): `{previewId}` returns `{counts:{created,updated,skipped}}`.
* `GET /api/admin/bootstrap` (admin): authenticated setup status only. It never creates accounts or exposes bootstrap credentials.

The visible workspace refreshes every 15 seconds and on window focus, except while editing or importing. Tables display 25 records per page with search and applicable status filters. Timetable course options are filtered by the selected department; unavailable rooms cannot be selected.

## Validation

Run `npm run typecheck`, `npm run lint`, `npm run build`, and `npm test`. Tests use Node's native TypeScript transform and experimental module-mocking APIs (Node 24 is verified). Tests cover booking boundaries, UNZA outlines, exact transfer-time thresholds, capacity/equipment constraints, maximum-size allocation batches and search bounds, mapping/validation, exact import size/count limits, private-address rejection, DNS pinning, provider failures and JSON handling.

With both apps running, `RUN_CAMPUS_SMOKE=1` and configured bootstrap admin credentials, run `node --env-file=.env --env-file=.env.local scripts\campus-smoke.mjs`. It tests public setup access and protected bootstrap status, authenticated CRUD, publication visibility, booking creation/conflicts/approval/edits/cancellation, timetable-driven cancellation, reference protection, missing-student errors, concurrent requests, import commits/idempotency/stale previews/collisions, credential preservation, activation, and live student sign-in/map/campus-data integration. Set `CAMPUS_TEST_URL` or `STUDENT_TEST_URL` to override the local app URLs.

The smoke script stages synthetic import previews directly for deterministic commit tests. Optionally set `RUN_EXTERNAL_IMPORT_SMOKE=1` to also preview public dummy users from JSONPlaceholder through the actual HTTPS connector; those users are never imported. Tests create uniquely named fixtures in the shared database and remove only those IDs in `finally`. Do not interrupt before cleanup.
