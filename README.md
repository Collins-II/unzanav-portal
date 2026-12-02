# UNZA Campus Administration

The active dashboard is the University of Zambia staff workspace, connected to UNZA Navigator through shared MongoDB collections and authenticated server-to-server APIs.

**Start here: [Campus setup, API contracts and validation](CAMPUS.md).**

Features: rooms and map locations with an interactive location picker, schools, study programmes and courses, timetable publishing, announcements, student-account administration, administrator-only external student/course API imports with preview, and booking approval/cancellation. Tables include pagination, status filters and automatic refresh. Run on port 3001 with `npm run dev`. Existing staff authentication remains separate from student users.

Administrators can manage company approvals and separate employer accounts from Companies & employer accounts. Both applications must connect to the same MongoDB database; provide initial passwords securely. The student app's employer workspace requires a transaction-capable MongoDB deployment. Verify the complete workflow before production use.

On the same page, administrators review employer-submitted internships, approve them for publication, return them with feedback, or close active listings. Changes to an active listing require a fresh review while existing applications remain intact. Existing active listings are not retroactively unpublished. Approval checks the reviewed revision, company approval and dates, and records the reviewer. Test approval, resubmission, company revocation and concurrent changes against an isolated transaction-capable database before deployment.

Under Opportunities & campus content, administrators create, edit, publish or archive graduate opportunities, bursaries, exam-prep links and scheduled sponsorships. Graduate and bursary applications use external HTTPS links and are not tracked in the app; eligibility is informational and published items disappear after their deadline. Resource links are organized by course code and name, not uploaded files. Check link safety, accuracy and permission to distribute materials before publication. Dates are entered in the administrator's local time and stored in UTC. Published sponsorships appear only during their scheduled interval on the selected wayfinding, timetable or notices placement, and only while the sponsoring company remains approved. Publishing is admin-only; drafts and archived items are hidden. Both applications must share a database. Test these workflows on an isolated database before deployment.

Administrators can mark an existing active student account as a verified alumnus from Student accounts. Alumni must opt in separately before their career story appears in the student application.

Under Academic records, administrators can import UTF-8 course-result CSV files with header `studentId,courseCode,courseName,academicYear,semester,grade,mark`; mark may be empty. Imports of up to 500 results are private drafts. Review all rows, then explicitly release or discard the batch. A later release supersedes matching student/course/year/semester results; batch source and actor information is retained. The system does not calculate academic standing or C.A from these grades. Both applications require the same transaction-capable database; test the workflow on an isolated database before use. The old student-app academic sync is disabled and legacy results are not automatically migrated.

The undergraduate catalogue in `lib/campus/undergraduate-catalogue.mjs` lists all 12 schools and 111 programmes from the 2027 intake advert. Each programme is categorized under its school. Per request, each also has a matching entry in Courses for catalogue/timetable selection; these entries are not semester curriculum modules, which the advert does not list. The advert does not state programme campuses, so newly seeded programmes use Great East Road (`main`) provisionally; administrators should verify campus assignments.

To insert any missing catalogue records without overwriting existing ones, run in PowerShell:

```powershell
$env:RUN_UNDERGRADUATE_CATALOGUE_SEED = "1"
npm run seed:undergraduate-catalogue
Remove-Item Env:RUN_UNDERGRADUATE_CATALOGUE_SEED
```

The catalogue seed reads `MONGODB_URL` and optional `DNS_SERVERS` from `.env` and `.env.local`, inserts schools/programmes transactionally, and stops on conflicts. To add the matching Courses entries, set `RUN_UNDERGRADUATE_COURSES_SEED=1` and run:

```powershell
$env:RUN_UNDERGRADUATE_COURSES_SEED = "1"
npm run seed:undergraduate-courses
Remove-Item Env:RUN_UNDERGRADUATE_COURSES_SEED
```

The Courses seed verifies the programme-to-school assignments, inserts missing entries in one transaction, preserves existing courses and aborts on conflicting codes or duplicate matches.

The following legacy dealership documentation describes dormant compatibility modules, not the current campus workspace.

---

## Legacy dealer portal

The staff back office for **IDI Motors** and the API behind the customer website ([car-web](../car-web)).

- **Inventory**: vehicles with photo galleries (Cloudinary), publishing, featured flags, reserved and sold status.
- **CRM**: leads pipeline, appointments (including website test-drive requests), sales, customers, reports and CSV exports.
- **Messaging**: a shared inbox for customer conversations. Customers write from the website and reply from a private link. Staff replies are delivered by email (Resend), with optional SMS and WhatsApp alerts (Twilio).
- **Authentication**: staff email and password sign-in (NextAuth credentials, bcrypt, JWT sessions). There are two roles, admin and staff, plus lockout after repeated failures and an audit log.
- **Preferences**: a display-currency toggle that uses admin-managed exchange rates (base currency ZMW), and a language switcher (English, Français, Português, Kiswahili).

## Architecture

```
car-web (customer site, :3000) ──► /api/public/*  (CORS-restricted, rate-limited, no auth)
                                         │
car-web-portal (staff UI, :3001) ──► /api/*  (session required, role-checked)
                                         │
                                     MongoDB  ·  Cloudinary  ·  Resend  ·  Twilio
```

| Path | Purpose |
| --- | --- |
| `app/` | Pages (dashboard, `admin/[section]`, `messages`, `admin/settings`, `login`) and API routes |
| `components/dealer/` | Portal UI: shell, sections, record forms, inbox, settings |
| `lib/domain.ts` | Shared Zod schemas, types and helpers (single source of validation) |
| `lib/database/` | Mongoose connection and models |
| `lib/server/` | Auth, HTTP helpers (errors, CORS, rate limiting), data mappers, conversations, messaging |
| `lib/client/` | Browser API client, workspace store (polling), preferences and i18n |
| `proxy.ts` | Route protection: redirects pages to `/login` and returns 401 for private APIs |

## Getting started

Requirements: Node.js 20+ and a MongoDB database (Atlas works).

```bash
npm ci
cp .env.example .env   # then fill in the values
npm run dev            # http://localhost:3001
```

1. Set `NEXTAUTH_SECRET`, `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The first sign-in creates that admin account if no staff exist yet. Afterwards, remove `ADMIN_PASSWORD` from the environment and manage the team in **Settings → Team**.
2. Under **Inventory**, an empty database offers **Load sample inventory** so the website has something to show.
3. Start the customer site (`../car-web`, port 3000) with `NEXT_PUBLIC_PORTAL_URL=http://localhost:3001`.

Scripts: `npm run dev`, `npm run build`, `npm start` (port 3001), `npm run lint`, `npm run typecheck`.

> If `mongodb+srv://` fails with `querySrv ECONNREFUSED`, the machine's DNS is refusing SRV lookups. Set `DNS_SERVERS=8.8.8.8,1.1.1.1`.

## Environment variables

See [.env.example](./.env.example) for the full annotated list. Without these values the portal still runs:

| Variable | Missing / placeholder behaviour |
| --- | --- |
| `RESEND_API_KEY`, `FROM_EMAIL` | Emails are skipped (messages still show in the inbox and on the customer thread) |
| `TWILIO_*` | SMS and WhatsApp alerts are skipped |
| `CLOUDINARY_*` | Uploads are disabled; staff can still paste `https://` image URLs |

**Settings → Messaging status** shows which channels are active.

## API

All responses are JSON. Errors use the shape `{ "error": "message" }`, with status codes 401, 403, 404, 409, 422, 429 and 5xx.

### Public (website)
Allowed origins come from `CLIENT_ORIGINS`.

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/api/public/vehicles` | Query: `q`, `make`, `body`, `fuel`, `minPrice`, `maxPrice`, `featured=1`, `sort` (`featured`, `newest`, `price-low`, `price-high`, `recent`), `page`, `limit` (max 100). Returns `{ vehicles, total, page, pages, makes }`. Lists only published vehicles that are not sold. |
| GET | `/api/public/vehicles/:slug` | Returns `{ vehicle, related }` |
| GET | `/api/public/settings` | Dealership name, contact details, base currency and rates |
| POST | `/api/public/enquiries` | `{ name, email, phone?, message, vehicleSlug? }`. Creates a lead and a conversation, emails the customer a private thread link, and alerts staff. |
| POST | `/api/public/appointments` | `{ name, email, phone?, vehicleSlug?, date: YYYY-MM-DD, time: HH:MM, type, notes? }`. Creates a **Requested** appointment for staff to confirm. |
| GET / POST | `/api/public/conversations/:token` | Reads the thread, or posts `{ body }` as the customer |
| POST | `/api/public/uploads` | Multipart `file` (JPG/PNG/WebP/AVIF, up to 8 MB). Uploads a customer photo to `${CLOUDINARY_FOLDER}/trade-ins` and returns `{ url }`. |
| POST | `/api/public/trade-ins` | `{ type: "Sell" \| "Swap", name, email, phone, make, model, year, mileage, fuel, transmission, body, color?, condition, askingPrice?, targetVehicleSlug?, notes?, images[1–12] }`. Creates a trade-in request plus a lead and conversation, and returns `{ token, threadUrl }`. |

The forms include a `website` honeypot field. Public endpoints are rate-limited per IP.

### Staff (session cookie required)
- `GET /api/workspace` returns everything the dashboard needs, including the signed-in user (`me`).
- CRUD:
  - `/api/vehicles[/:id]`
  - `/api/leads[/:id]`: a PATCH with only `{ stage }` changes the stage.
  - `/api/appointments[/:id]`: a PATCH with only `{ status }` changes the status.
  - `/api/sales`: recording a sale marks the vehicle Sold and the lead Won.
- Inbox:
  - `/api/conversations`
  - `/api/conversations/:id`: opening a conversation marks it read; a PATCH sets `{ status }`.
  - `/api/conversations/:id/messages`: POST a reply.
- `POST /api/upload`: multipart `file`, JPG/PNG/WebP/AVIF up to 8 MB. Vehicles take up to 12 photos; the admin uploads several in parallel and resizes them in the browser.
- Trade-ins (sell to us / swap & top-up):
  - `GET /api/trade-ins`
  - `PATCH /api/trade-ins/:id` with `{ status?, offer?, staffNotes? }`. Use DELETE (admin only) to remove a request.
  - `POST /api/trade-ins/:id/inventory`: once a request is Accepted, creates an unpublished vehicle with its photos.
- `POST /api/account/password` changes your own password.
- Admin only:
  - `/api/settings`, plus `POST /api/settings/rates` to refresh live rates.
  - `/api/staff[/:id]`: add members, change role, activate or deactivate, reset passwords.
  - `GET /api/audit`
  - `POST /api/seed`: sample inventory, only when the database is empty.
- `GET /api/health` reports database status (for uptime checks).

## Security notes

- Passwords are hashed with bcrypt (cost 12). After 5 failed sign-ins an account is locked for 15 minutes, and sign-in attempts are rate-limited per IP.
- Sessions are 12-hour JWTs in an httpOnly cookie with a portal-specific name, so they don't clash with other apps on `localhost`. Each API request re-checks that the account is still active and re-reads its current role.
- Customer conversation tokens are stored only as SHA-256 hashes plus an AES-GCM sealed copy derived from `NEXTAUTH_SECRET`. Rotating the secret invalidates existing customer links.
- All input is validated with Zod and CSV exports are protected against formula injection. Security headers are set in `next.config.ts`: frame denial, nosniff, referrer policy, permissions policy, and HSTS in production.
- The rate limiter is in memory and therefore per instance. When running multiple instances, put a shared limiter (for example Redis) or the platform's WAF in front.
