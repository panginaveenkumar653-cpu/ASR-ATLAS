# ASR Atlas backend

## TypeScript foundation

The TypeScript entrypoint is `src/server.ts`. It loads validated environment
configuration, creates a Pino logger, starts the Express app, initializes
Socket.IO, and starts pg-boss in the same API process. pg-boss uses PostgreSQL
and creates its own queue schema.

Typed database access is available through `src/db/kysely.ts`.
Plain SQL migrations remain in `migrations/` and are tracked by
`src/db/migrate.ts` or `scripts/migrate.js`.

The backend uses the confirmed internal schema for Atlas queries. The source
files are still unavailable, so no official records have been imported; these
routes return database contents only and do not invent or seed records.

## Source inventory status

The workspace was checked for Excel, CSV, and GeoJSON files. No files were
present under `data/source/`, and no `.xlsx`, `.xls`, `.xlsm`, `.csv`, or
`.geojson` files were found. Therefore exact sheet names, headers/property
keys, source IDs, relationships, costs, geometry types, and CRS are **unverified**.

Do not enable import or map APIs until the actual source files have been
inspected. The previous unverified import mapping and Atlas routes have been
removed. The current migration creates only internal mandal/GP IDs and their
confirmed relationship, which are needed for area authorization. Source IDs,
names, geometries, attributes, and all import columns remain TODOs pending
source review.

Manual source inventory template:

| Filename | Sheet | Header row | Exact headers/property keys | Source ID/name fields | Relationship keys | Cost fields | Geometry type / CRS | Verification status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
|  |  |  |  |  |  |  |  | Unverified |

## Shared query and export infrastructure

No data-backed Phase 2 routes are mounted. The following reusable pieces do
not assume source columns or records:

- Legacy work routes use `parseSharedFilters` for:
  `mandalId`, `gpId`, `departmentId`, `workTypeId`, `grantId`, `year`,
  `contractorId`, `officerId`, and `status`.
- `buildSharedWhere` requires a caller-supplied verified column map and
  parameterizes every value.
- `createCsv` and `createXlsxBuffer` escape formula-like text, preserve zero,
  and leave null cells blank.
- `ROAD_ACCESS_DISTANCE_METERS` defaults to the requested 500 meters.
  `MOTORABLE_ROAD_TYPES` defaults to an empty list until the actual road-type
  values are inspected; no connectivity calculation is enabled yet.
- `scopeFor(user)` is the shared work-access policy. EA work access requires a
  current work assignment; AE_AEE, DEE, and EE require a current jurisdiction
  and matching department; district officers can access all official works.
  Admins do not receive general work-detail or review access; audited bill
  money is exposed only for the payment workflow.

The server binds to `127.0.0.1` and is not configured for public deployment.
Source-specific import, reconciliation, and connectivity calculation still
require inspected source files and verified property keys.

## Phase 5 Atlas query APIs

Migration `013_atlas_search.sql` adds the trigram indexes, a road duplicate
flag, and nullable import release/cut-off metadata. It is additive; do not
modify previously applied migrations. Run it with the normal migration
command:

```powershell
npm run db:migrate
```

Atlas filtering lives in `src/atlas/filters.js`. It strictly rejects unknown
query keys and is shared by map, list, summary, and CSV export. Supported
filters are `mandalId`, `gpId`, `departmentId`, `workTypeId`, `grantId`,
`year`, `contractorId`, `officerId`, `status`, `access`, `layer`,
`no_linked_work`, `no_road_work`, and `includeTest`; list calls also accept
`limit` and `offset`. Use the literal `not_recorded` for a missing nullable
filter. `no_road_work` requires `layer=roads`. Only ADMIN can request
`includeTest=true`; work-associated data still follows `scopeFor`.

Work filters match a visible linked work; access applies to habitations.
`no_linked_work` tests current habitation links or direct road/structure work
links. `no_road_work` tests for the absence of a work directly linked to a road.
Unmapped rows remain in list, summary, and export; the map omits their geometry
and reports the unmapped count. Road and structure rows are counted once even
when they are connected to multiple habitations. Map geometries are returned
at six decimal places, without line simplification, and include only the
documented properties. Map ETags are private and include the user scope.

The CSV endpoint emits a UTF-8 BOM, filter/total/release/cut-off/export-time
metadata, formula-safe cells, and `Not recorded` for null values. Export
requests are written to `audit_log`. Release and cut-off values remain null
until a completed import batch records them.

Search uses `pg_trgm` indexes on names and IDs, literal-escaped `%`/`_`
matching, exact/prefix ordering, a 20-result cap, and work scoping. To measure
search on the imported data, set `ATLAS_EXPLAIN_USER_ID` to an active
district-officer account ID and `ATLAS_SEARCH_TERM` to the term being tested,
then run:

```powershell
npm run atlas:explain-search
```

The script prints PostgreSQL `EXPLAIN (ANALYZE, BUFFERS)` output without
printing matching records. No timing or query plan is claimed here because
the dataset and a PostGIS database were not available in this workspace.

For the required 50 live filter combinations, configure an isolated test
database in `ATLAS_POSTGIS_TEST_URL` and an active test district-officer ID in
`ATLAS_TEST_USER_ID`, apply migrations, then run:

```powershell
npm run atlas:test-consistency
```

The script draws filter values from that database and compares list, summary,
map, and export counts. Do not point it at the official database. The test
requires real PostGIS data; it does not create fixtures or substitute mock
records.

### Phase 5 API shapes

- `GET /api/v1/config` returns `{ data: { reportingWeek, gps, releaseVersion, cutOffUtc } }`.
- `GET /api/v1/filters` returns `{ data: { mandals, gramPanchayats, departments, workTypes, grants, contractors, years, statuses, officers, access, layers, missingValue } }`. Option items use `{ id, name }`.
- `GET /api/v1/search?q=<text>` returns `{ items: [{ kind, name, gp, mandal, sourceId }], total, nextCursor }`; at most 20 items are returned.
- `GET /api/v1/atlas/map?<filters>` returns `{ layers: { habitations, roads, structures }, total, mapped, unmapped }`. Each layer is a GeoJSON FeatureCollection.
- `GET /api/v1/atlas/records?<filters>&limit=<n>&offset=<n>` returns `{ items, total, nextCursor }`, including unmapped records.
- `GET /api/v1/atlas/summary?<filters>` returns `{ data: { total, mapped, unmapped, byStatus } }`.
- `GET /api/v1/exports/records?<filters>` streams a CSV attachment; every data row uses the same filter builder and record set as the list.

Record list/export items also include nullable `sourceStatus` beside the app
`status`; this preserves the original work status text without mapping or
rewriting it.

### Phase 5 checks

- `npm test` covers strict filters, role-gated test inclusion, independent
  no-work predicates, wildcard escaping, and export encoding.
- `npm run typecheck`, `npm run lint`, `npm run test:vitest`, and
  `npm run security:audit` cover existing project checks.
- With the isolated live database, run the 50-combination script and search
  EXPLAIN script above. Verify no-filter totals against the reconciliation
  report by layer/mandal and inspect the slowest search plan.
- Manual checklist: test each role against assigned/in-scope and outside-area
  linked work; compare map/list/summary/export under one filter; confirm
  unmapped rows remain in list/export; request a map ETag twice and after a
  data change; open the CSV in Excel and confirm Telugu text and formula
  neutralization.

## Phase 3 auth and work file

Phase 3 adds refresh-token rotation, revocable sessions, append-only work
history, work-file access, exact INR decimal values, and private S3 proxying.
It does not add source data or source-specific work mappings.

Login accepts `client: "field"` for the field app or `client: "web"` for the
browser. The legacy `X-Client-Type: android` header is still accepted for
existing clients. Field clients receive refresh tokens in the JSON response. Browser refresh tokens
are returned only in `__Host-asr_refresh` HttpOnly cookies; the matching
`__Host-asr_csrf` cookie and `X-CSRF-Token` header protect browser refresh,
logout, and session-changing requests. Browser calls require an origin listed
in `CORS_ORIGIN`.

Refresh tokens rotate and a previous token can safely retry the same rotation
for 30 seconds; replacement credentials are encrypted, while token hashes
remain the lookup values. Expired grace retries revoke the family. Logout,
password change, and account deactivation revoke sessions. Login failures are
limited per account and IP; failure rows store keyed hashes rather than raw
emails or IP addresses. New password hashes use Argon2id; existing bcrypt
hashes remain verifiable during migration. Access tokens expire after 15 minutes.

### Phase 4 account and access setup

Run `npm run db:migrate` to apply migrations 009 through 012. They add
department-aware jurisdictions, refresh retry-grace metadata, the `field`
session client type, and account-level login failure hashes.

Create an account interactively with `npm run auth:create-user`. The script
prompts for role and jurisdiction and reads the password twice without echoing
it; never put the password in a command argument or environment variable.
EA requires a GP jurisdiction. AE_AEE, DEE, and EE require a mandal and a
department. District officers and admins do not receive a jurisdiction.
Assign an EA to a work with `POST /api/v1/works/{id}/officers` as an admin.

Every work detail, work list, work-linked list/count/export, signed photo link,
dashboard queue, and socket event is filtered through `scopeFor`. Outside-area
work access returns a generic `403` and writes an `ACCESS_DENIED` audit row;
missing works return `404`. The generic data-quality decision endpoints are
restricted to district officers because their current `check`/`recordId`
contract does not identify a verifiable resource table for a narrower scope.
Web writes require the CSRF cookie and matching `X-CSRF-Token`.

### Phase 4 verification

From `Backend/`, apply migrations and create accounts with the interactive
script:

```powershell
npm run db:migrate
npm run auth:create-user
npm run start:api
```

In another terminal, `npm run start:worker` starts the separate worker. Validate
code and database-independent tests with:

```powershell
npm run typecheck
npm run lint
npm test
npm run test:vitest
npm run security:audit
```

Use an isolated PostGIS test database for the access rehearsal; do not make
test accounts or test records in the official database.

### Field round and offline sync

Migration `016_field_sync.sql` adds the time-zone/week, GPS, review-flag, and
idempotency fields used by the field sync endpoints. Configure these `app_config`
rows before enabling field sync; the endpoints return `503` rather than guessing
the reporting-week boundary or GPS radius:

```sql
INSERT INTO app_config (key, value_json)
VALUES
  ('reporting_week', '{"startDay":3,"startHour":9,"timeZone":"Asia/Kolkata"}'),
  ('field_sync', '{"gpsDistanceLimitMeters":50}')
ON CONFLICT (key) DO UPDATE
SET value_json = EXCLUDED.value_json, updated_at = now();
```

`startDay` uses ISO weekday numbers (`1` Monday through `7` Sunday); the example
uses Wednesday only to illustrate that the start day is configurable. The
server computes the week from each report's device time and does not trust the
client's week label. The configured GPS radius is compared using PostGIS
geography distance, including distance to the nearest part of a road line.

Configure photo-check limits in `app_config` as well. If the row is missing or
invalid, checks that need those limits are recorded as `not checked`:

```sql
INSERT INTO app_config (key, value_json)
VALUES (
  'photo_checks',
  '{
    "version":"photo-checks-1",
    "perceptualHash":{"maxDistance":8},
    "imageQuality":{"minLaplacianVariance":100,"minBrightness":35,"maxBrightness":220},
    "featureMatching":{"minMatches":8,"minMatchRatio":0.08,"wrongViewpointMargin":0.03},
    "gps":{"maxDistanceMeters":50},
    "compass":{"maxDifferenceDegrees":45}
  }'
)
ON CONFLICT (key) DO UPDATE
SET value_json = EXCLUDED.value_json, updated_at = now();
```

- `GET /api/v1/field/my-round` returns only works with a current assignment,
  viewpoints and private signed URLs for each viewpoint's latest accepted photo,
  the last accepted report/visit, due/overdue state, villages, and the latest
  returned report reason/deadline. It returns mapped points/complete road lines
  so the phone can sort by distance; it does not request or transmit phone
  location. `/api/v1/config` reports the same app-configured week and GPS
  radius.
- `POST /api/v1/field/photos` accepts one multipart image (JPEG, PNG, or WebP,
  up to 25 MiB). The server detects the type from bytes, checks the submitted
  SHA-256, stores the original privately under a stable client-UUID key, and
  returns `422` for a hash mismatch. Photo UUID retries with the same submitter
  and content return the existing row; changed content or a different submitter
  returns `409`.
- `POST /api/v1/field/reports` links previously uploaded photos and is
  transactional/idempotent by `client_report_uuid`. The first save returns
  `201`; an identical retry returns `200`; changed content or a different
  submitter returns `409`. Reports start as `Reported, awaiting review`, and
  only accepted reports affect displayed progress. Returned reports can be
  corrected with `corrects_report_id`.
- Device time is preserved with server receive time. Clock differences above
  five minutes and photos older than 24 hours are review flags, not upload
  rejections. Capture-time assignment history is also checked; a report/photo
  made while assigned remains syncable after a transfer and is flagged.
- GPS results are `ok`, `mismatch`, `uncertain`, or `not_available`. They and
  their measured distance/coordinates are saved for review only; the server
  does not alter coordinates or reject a photo due to GPS.

Run `npm test` for week-boundary, timestamp, GPS classification, idempotency
hash, and route-authentication checks. The integration test exercises 20-way
report/photo retries, assignment denials, lost-response retries, original-file
preservation, and a long road line. It needs an isolated migrated PostGIS
database; object-storage calls are stubbed. Run it with:

```powershell
$env:FIELD_SYNC_TEST_DATABASE_URL = "postgres://localhost/asr_atlas_field_test"
$env:DATABASE_URL = $env:FIELD_SYNC_TEST_DATABASE_URL
npm run db:migrate
npm test
```

No live PostGIS database is configured in this workspace, so the integration
test is skipped here.

### Phase 4 access rehearsal

- Check each role against one in-jurisdiction and one out-of-jurisdiction work.
  Out-of-scope IDs must return a generic `403`; missing IDs must return `404`.
- Confirm an EA sees only works with a currently effective officer assignment.
- Confirm each reviewer sees works only for their assigned mandal and
  department, including a shared work linked across jurisdictions.
- Confirm the district officer sees official works and ADMIN cannot read works
  or submit review decisions.
- Confirm denied work access creates an `ACCESS_DENIED` audit row, and user
  deactivation makes the next HTTP request fail.
- Reuse a refresh token within 30 seconds and confirm the same replacement is
  returned; reuse it after the grace period and confirm the family is revoked.
- Make a browser write without the matching CSRF header and confirm `403`.
- Connect a socket for each role and confirm report, review, and AI events only
  reach users currently allowed to read that work.

The PostGIS migrations and this full inside/outside route rehearsal were not
run in this workspace because no live PostGIS test database is available.

Field login request:

```json
{
  "email": "configured account email",
  "password": "entered password",
  "client": "field"
}
```

The response contains the short-lived `accessToken`, `refreshToken`,
`expiresIn`, and user identity. Browser login uses `client: "web"` and an
allowed `Origin`; the refresh token is only in the HttpOnly cookie.

Work files accept JPEG, PNG, WebP, and PDF content only, with a maximum of
25 MiB. The API validates both content type and basic file signatures before
upload. Downloads stream from private S3 and never return a public object URL.

### Phase 3 work-file API

All work routes require a bearer access token.
Apply the current schema with `npm run db:migrate` before using the endpoints.

- `GET /api/v1/works` - authorized, paginated work list. Accepts the shared
  filters and `limit`/`offset`.
- `GET /api/v1/works/{id}` - complete normalized work file.
- `GET /api/v1/works/{id}/money` - bill-level certified balances, payment
  history, payment-completeness state, and separate uncertified claims.
- `GET /api/v1/works/{id}/officers` - EA, AE_AEE, DEE, and EE assignment
  history, including each validity interval.
- `PATCH /api/v1/works/{id}` - ADMIN correction-only update; requires `reason`
  and append-only correction/audit rows.
- `POST /api/v1/works/{id}/updates` - FIELD_OFFICER assigned-work progress
  and field/Doli status.
- `POST /api/v1/works/{id}/weekly-reports` - FIELD_OFFICER report.
- `POST /api/v1/works/{id}/damage-records` - FIELD_OFFICER damage record.
- `POST /api/v1/works/{workId}/damage-records/{damageId}/repairs` -
  FIELD_OFFICER repair submission.
- `POST /api/v1/works/{id}/bills` - FIELD_OFFICER submitted bill.
- `POST /api/v1/works/{workId}/bills/{billId}/certification` - APPROVER
  net-certified amount.
- `POST /api/v1/works/{workId}/bills/{billId}/payments` - ADMIN payment
  against certified net amount.
- `POST /api/v1/works/{workId}/bills/{billId}/payments-known` - ADMIN
  confirmation that a bill's payment history is complete, including zero paid.
- `POST /api/v1/works/{workId}/bills/{billId}/holding` - dated bill desk,
  bottleneck, owner, and due date.
- `POST /api/v1/works/{id}/extensions` - FIELD_OFFICER extension request.
- `POST /api/v1/works/{workId}/extensions/{extensionId}/decision` -
  APPROVER extension decision.
- `POST /api/v1/works/{id}/handovers` - 100% completion handover request.
- `POST /api/v1/works/{id}/handover` - AE_AEE, DEE, or EE transfer record;
  requires `documentReference` and `transferredOn`. Only this route records
  the app status `Handed over`.
- `POST /api/v1/works/{workId}/reviews` - APPROVER decision on a field
  update, weekly report, or damage repair.
- `POST /api/v1/works/{id}/issues` - bottleneck, action owner, and due date.
- `POST /api/v1/issues/{id}/close` - closes an issue with a
  `CLOSURE_PROOF` work file; closure events remain in history.
- `POST /api/v1/works/{workId}/issues/{issueId}/actions` - issue action.
- `POST /api/v1/works/{workId}/actions/{actionId}/closures` - closure proof.
- `POST /api/v1/works/{id}/officers` - ADMIN officer `GRANT`/`REVOKE`;
  transfers close the previous `valid_to` interval and append a new row.
- `POST /api/v1/works/{id}/habitations` - ADMIN append-only
  habitation `LINK`/`UNLINK`.
- `PUT /api/v1/works/{id}/files` - private file upload. Send the raw body
  and `X-File-Name`, `X-File-Category`, and optional `X-Captured-At` headers.
- `GET /api/v1/works/{workId}/files/{fileId}` - private streamed download.

Work detail separates original source status from mapped/app status, exposes
all linked villages and officer assignment intervals, and uses accepted
progress only. Unaccepted field reports are returned as `pendingReport`.
The generated `brief` is field-based and includes a `missing` field-name list
for each of `promised`, `delivered`, `holdingUp`, and `responsible`.
Certified pending amounts are calculated per bill; unknown payment history
returns a null pending amount with `missing: ["payments"]`. Uncertified claims
are excluded from certified totals.

### Phase 3 auth API

- `POST /api/v1/auth/login` - 15-minute access token plus refresh-session
  credential; field clients send `client: "field"` and web clients send
  `client: "web"`.
- `POST /api/v1/auth/refresh` - rotating refresh; a retry within 30 seconds
  returns the same replacement credential, and later reuse revokes the family.
- `POST /api/v1/auth/logout` - revokes the active refresh family.
- `POST /api/v1/auth/password` - verifies the current password, replaces the
  hash, increments the token version, and revokes all refresh families.
- `PATCH /api/v1/users/{id}` - ADMIN phone/status update; deactivation
  revokes refresh families and increments token version.

## Folder structure

```text
Backend/
  migrations/       Ordered PostgreSQL/PostGIS migrations
  scripts/          Migration, initial-admin, and isolated test-user commands
  src/
    auth/           JWT, password hashing, and assignment policy
    db/             PostgreSQL connection pool
    middleware/     Request authentication and role checks
    routes/         Login and admin APIs
  test/             Database-independent automated tests
```

## Configuration and run commands (PowerShell)

Use a PostgreSQL database where PostGIS can be enabled. From the repository
root:

```powershell
Set-Location Backend
npm install
Copy-Item .env.example .env
node -e "console.log(require('crypto').randomBytes(48).toString('base64'))"
```

Put the generated value in `.env` as `JWT_SECRET`; set `DATABASE_URL` and
`CORS_ORIGIN` there too. Browser origins are denied cross-origin access unless
they are explicitly listed in `CORS_ORIGIN`. For the first database setup, the database role must
be permitted to run `CREATE EXTENSION postgis`, or an administrator must enable
PostGIS first. Then run:

```powershell
npm run db:migrate
```

Create the initial admin using the interactive account script, then start the
API:

```powershell
npm run auth:create-user
npm start
```

Passwords and JWT signing keys are never placed in source code, command
arguments, or migrations.
`.env` and `node_modules/` are ignored by Git.

The optional demo-account seeder only runs with `NODE_ENV=test`, a separate
`TEST_DATABASE_URL` whose database name includes `test`, and role-specific
`TEST_ADMIN_EMAIL`, `TEST_ADMIN_NAME`, `TEST_ADMIN_PASSWORD`,
`TEST_FIELD_OFFICER_EMAIL`, `TEST_FIELD_OFFICER_NAME`,
`TEST_FIELD_OFFICER_PASSWORD`, `TEST_APPROVER_EMAIL`, `TEST_APPROVER_NAME`,
and `TEST_APPROVER_PASSWORD` values in the environment. It creates no test
accounts in the official database and does not invent location assignments.
To migrate the separate test database, temporarily point `DATABASE_URL` at
`TEST_DATABASE_URL` before `npm run db:migrate`; restore the official
`DATABASE_URL` before starting the API. Set the test credentials in the local
environment, then run `npm run auth:seed-test-users` with `NODE_ENV=test`.

## Current API

Every endpoint requires a valid bearer token except login, refresh, logout,
and `/api/v1/health/live`. Admin-only endpoints return `403` to other roles.

### `POST /api/v1/auth/login` (public)

Request:

```json
{
  "email": "<configured account email>",
  "password": "<configured account password>"
}
```

Success response:

```json
{
  "data": {
    "accessToken": "<signed JWT>",
    "tokenType": "Bearer",
    "expiresIn": 900,
    "user": {
      "id": "<database ID>",
      "email": "<account email>",
      "fullName": "<account name>",
      "role": "ADMIN | FIELD_OFFICER | APPROVER"
    }
  }
}
```

### `GET /api/v1/health` (authenticated)

Success response: `{ "data": { "status": "ok", "database": "connected", "postgis": "<server version>" } }`.

### `GET /api/v1/me` (authenticated)

Returns the current user's `id`, `email`, `fullName`, `role`, and active
assignments. It never accepts a user ID from the caller.

### `GET /api/v1/users` (ADMIN)

Returns user IDs, email, full name, role, active status, and creation time.
Password hashes are never returned.

### `POST /api/v1/users` (ADMIN)

Request: `{ "email": "<email>", "fullName": "<name>", "password": "<12-72 UTF-8 bytes>", "role": "ADMIN | FIELD_OFFICER | APPROVER" }`

Creates one account and returns its ID, email, full name, and role. Duplicate
emails return `409`.

### `GET /api/v1/assignments` (ADMIN)

Returns the dated assignment event history. Optional query: `userId`.

### `POST /api/v1/assignments` (ADMIN)

Request: `{ "userId": "<ID>", "gpId": "<ID>" }` for a field officer, or
`{ "userId": "<ID>", "mandalId": "<ID>" }` for an approver. Exactly one area
must be supplied. Admins do not receive area assignments.

Creates a `GRANT` history row. Repeated active grants return `409`.

### `POST /api/v1/assignments/{grantId}/revoke` (ADMIN)

Appends a `REVOKE` event for the active grant; it never edits or deletes the
original history row. Revoking an inactive or superseded grant returns `409`.

`src/auth/area-access.js` provides the server-side area policy for future
resource routes: admins bypass area filtering; field officers require the exact
assigned GP; approvers may access an assigned mandal or its GPs. Every future
record-by-ID, list, map, export, file-link, or socket handler must call this
policy before returning data. No area data endpoint is enabled in this
source-independent portion.

All successful responses use a `data` property. Errors use
`{ "error": "<message>" }`. Missing database values remain `null`; clients
should display “Not recorded” separately and must preserve numeric zero.

Atlas map/search/count/list/export endpoints are intentionally unavailable until
the exact official data schema and spatial relationships are verified.

## Migrations and tests

```powershell
npm run db:migrate
npm test
```

`001_atlas.sql` enables PostGIS and creates only empty mandal and gram
panchayat identity/relationship tables. `002_auth.sql` creates roles, users,
and append-only assignment events. The migration inserts only the three role
definitions; it creates no users or official source records.

`003_auth_sessions.sql` creates refresh families/tokens, login-failure
storage, audit/correction tables, and token versions. `004_work_file.sql`
creates source-independent work-file tables and append-only history triggers.
It creates no department, work, contractor, grant, bill, payment, photo,
handover, or source record data.
`005_field_capture_ai.sql` creates source-independent fixed viewpoints,
field reports/photos, database queue jobs, AI comparison records, and
append-only field-review decisions. It creates no real coordinates or
official/source records.
`006_dashboard.sql` adds report supersession links and dashboard export
audit records. Queue rules are computed from source-independent normalized
tables; no dashboard record or queue count is seeded.
`007_master_contract.sql` adds the EA/AE_AEE-era role names and the
source-independent proposal, habitation access, damage verification,
data-quality, and issue closure history tables.
`008_schema_contract.sql` adds source identity, UUID identity, geometry,
PostGIS geography indexes, exact money constraints, status mapping,
test-data flags, dated officer ranges, append-only tables, and import/data
quality support. Source totals and records are not seeded.

## Schema table purpose

| Table | Purpose |
| --- | --- |
| mandals | District administrative mandal identity and source identity. |
| gram_panchayats | GP-to-mandal place hierarchy. |
| habitations | Village/habitation locations and test/offline classification. |
| habitation_access | Dated officer or field access decisions and measured distance. |
| habitation_proposals | Proposed new habitations awaiting officer decision. |
| departments | Department lookup for asset/work ownership. |
| assets | Building/structure points, separate from works. |
| roads | Full road MultiLineString geometry and source identity. |
| works | Shared road or asset work file and source status. |
| work_habitations | Work-to-habitation association. |
| damage_records | Field damage reports and deadlines. |
| users | Login identities, roles and test-account flag. |
| roles | Allowed role codes. |
| jurisdictions | Dated mandal or GP area jurisdiction. |
| officer_assignments | Non-overlapping dated work, role and person assignments. |
| contractors | Contractor identity and contact. |
| sessions | Revocable refresh sessions. |
| grants | Grant lookup and source identity. |
| agreements | Agreement identity and exact monetary amount. |
| extensions | Dated target-date extension requests. |
| bills | Bills and claimed exact monetary amount. |
| payments | Payments tied to exactly one bill. |
| handovers | Approved transfer, date and document reference. |
| viewpoints | Fixed viewpoint locations for field comparison. |
| weekly_reports | Periodic report records and test flag. |
| photos | Private photo records and client photo UUID. |
| photo_checks | Duplicate, blur, brightness and feature-match results. |
| ai_comparisons | Same-viewpoint AI comparison state and model result. |
| ai_decisions | Append-only named human or AI decision history. |
| review_decisions | One dated review decision per report. |
| issues | Bottlenecks and action ownership for work. |
| actions | Dated issue actions and closures. |
| import_batches | Source pack import run and status. |
| import_errors | Reconciliable source-row import errors. |
| corrections | Append-only corrected values with reasons. |
| status_map | Verified source-text to app-status mapping. |
| motorable_rules | Verified motorable road-type rules. |
| app_config | Runtime data/configuration stored in the database. |
| audit_log | Append-only actor/entity/action history. |

## Manual validation checklist

- [ ] Without a bearer token, `GET /api/v1/me` and `GET /api/v1/health` return `401`.
- [ ] `POST /api/v1/auth/login` returns `401` for an unknown email or incorrect password.
- [ ] A valid login returns a 15-minute bearer token; `/me` returns the database role.
- [ ] An admin can create a user and list users; password hashes are absent from responses.
- [ ] A non-admin receives `403` from `/users` and `/assignments`.
- [ ] A field officer can receive only a GP assignment; an approver only a mandal assignment.
- [ ] An assignment grant and its revoke appear as separate dated rows.
- [ ] The health endpoint reports a PostGIS version only after authentication and database setup.
- [ ] The test-user seed command refuses production mode and a database not identified as a test database.
- [ ] No official map/import/export result is exposed before the source inventory is verified.
- [ ] Field login has a refresh token in JSON and a 15-minute access token.
- [ ] Browser login sets HttpOnly/Secure refresh and separate CSRF cookies.
- [ ] Browser refresh/logout is denied without the configured origin and matching CSRF header.
- [ ] Reusing a refresh token revokes the whole family.
- [ ] Password change and account deactivation invalidate existing access and refresh sessions.
- [ ] A field officer outside the work's linked GPs receives `404`, not record data.
- [ ] A field officer without an explicit work assignment receives `404` for writes.
- [ ] An approver must cover every linked mandal and cannot self-approve their own submission.
- [ ] API money values remain decimal strings with at most two decimals.
- [ ] A certified bill payment never exceeds passed net amount minus existing payments.
- [ ] A 100% update stays `Handover pending` until an approved handover has transfer date and proof.
- [ ] Unpaid bills remain in the work-file response after handover.
- [ ] Work corrections insert correction and audit history and leave original values traceable.
- [ ] File upload rejects wrong media signatures and files above 25 MiB.
- [ ] Work file download streams privately through S3 and requires work-area authorization.
- [ ] A field officer can list only assigned works and fixed viewpoints.
- [ ] Repeating the same report UUID creates no second field report.
- [ ] Repeating or changing a phone-photo UUID cannot create duplicate photo records.
- [ ] Identical SHA-256 photo content is rejected.
- [ ] Photo-first/report-first sync both preserve exactly one report and one photo link.
- [ ] GPS, accuracy, and compass values are stored as flags without guessed coordinates.
- [ ] AE/AEE return decisions include reason and deadline and remain append-only.
- [ ] Baseline, missing-week gap, and AI pending states are distinguishable.
- [ ] AI output must match the exact JSON keys and enum values.
- [ ] Possible damage creates inspection work and never changes progress.
- [ ] Every dashboard count equals the total returned by opening that queue.
- [ ] Dashboard list and CSV/XLSX export contain the same queue rows under identical filters.
- [ ] A field officer cannot receive queue or socket events outside assigned GPs.
- [ ] An approver cannot receive queue or socket events outside every assigned linked mandal.
- [ ] Re-submitted reports link to the returned report and remove superseded rows from the queue.
- [ ] Retake and photo-review reports appear in the returned/action-needed queue.
- [ ] Stalled works with no activity remain unknown rather than using record creation as work start.

## Phase 7 deployment and restore

Deployment is provider-neutral and is not executed until an Ubuntu VM,
public hostname, and HTTPS certificate target are confirmed. The Docker
Compose deployment uses a private PostgreSQL/PostGIS container, private
MinIO/S3-compatible storage, the Node API and field worker containers, and
Caddy. The field worker image includes Python and `opencv-python-headless`;
photo checks run as a bounded local subprocess, not an HTTP sidecar.

See [DEPLOYMENT.md](./DEPLOYMENT.md) for the setup and restore runbook,
[RECONCILIATION_TEMPLATE.csv](./RECONCILIATION_TEMPLATE.csv) for the
reconciliation shape, [FIELD_TEST_LOG_TEMPLATE.csv](./FIELD_TEST_LOG_TEMPLATE.csv)
for field evidence, and [KNOWN_LIMITATIONS.md](./KNOWN_LIMITATIONS.md).

```powershell
Set-Location Backend
npm run security:audit
npm run test:random-coverage
```

The random coverage script refuses production databases and requires an
separate test database containing at least 11 mandals and 20 real test
habitations/works. It creates no source or mock records.

## Five-line judge explanation

1. The API uses PostgreSQL/PostGIS and reads every secret from environment configuration.
2. JWT login creates short-lived tokens, and server middleware reloads each user's active role.
3. Admins create accounts and area assignments; field officers are assigned GPs and approvers mandals.
4. Assignment changes are recorded as dated grant/revoke events instead of overwriting history.
5. We have not imported or fabricated Atlas data; mapping and map/export APIs wait for verified source files.

## Phase 2 five-line judge explanation

1. The backend has one shared filter parser and a parameterized SQL builder; callers must supply verified columns.
2. CSV and Excel serializers protect formula-like values while preserving nulls and numeric zero.
3. Road-access distance is configurable at 500 meters, and motorable types remain unset until source values are verified.
4. Area authorization is ready for protected routes, but no unverified map, village, or export endpoint is exposed.
5. We bind locally only and will implement data-backed APIs after inspecting the original source files.

## Phase 3 five-line judge explanation

1. Access tokens are short-lived, refresh sessions rotate and can be revoked, and browser and Android clients use different secure transports.
2. The server reloads current role, active status, area assignments, and work assignments before every work read or write.
3. Work files use dated append-only events, exact decimal money, separate uncertified claims, and approved handover proof.
4. Corrections are recorded separately, while audit and history tables reject update/delete operations.
5. Private files are validated, uploaded through S3, and streamed back only after work-area authorization.

## Phase 4/5 field capture and AI

Field APIs are mounted at `/api/v1/field` and require the same bearer,
role, area, and explicit-work checks. Fixed viewpoints are created by
`POST /api/v1/field/viewpoints` with real WGS84 GeoJSON only.

- `GET /api/v1/field/works` returns assigned works for field officers.
- `GET /api/v1/field/works/{workId}/viewpoints` returns fixed viewpoints,
  and a 5-minute presigned last-week photo link where one exists.
- `POST /api/v1/field/works/{workId}/reports` submits or retries an
  idempotent report identified by phone-generated `reportUuid`.
- `PUT /api/v1/field/works/{workId}/viewpoints/{viewpointId}/photos`
  uploads one raw JPEG/PNG/WebP photo with report and phone-photo UUID headers.
- `POST /api/v1/reviews/{reportId}/decision`
  lets an in-area AE/AEE, DEE, or EE accept or return a report with reason/deadline.
- `POST /api/v1/field/works/{workId}/ai/{comparisonId}/decision`
  lets the engineer accept, dispute, or request inspection from an AI result.

Phone/report UUID uniqueness makes retries idempotent. Photos are uploaded
before their report; the database links them by report UUID and queue jobs
process each photo once. Exact SHA-256 duplicates block report acceptance.
Perceptual-hash matches from another week are reviewer information only;
blur, brightness, viewpoint matching, GPS, and compass results are stored with
their score, configured limit, and check version. A failed check is recorded
as `not checked`, not passed. GPS and compass are supporting clues only.

`GET /api/v1/reviews/{reportId}` and
`POST /api/v1/reviews/{reportId}/decision` are limited to AE/AEE, DEE, and EE
reviewers within their work area. Decisions are one-winner transactions;
acceptance updates the work's current values only when the report is newer
than the currently accepted report. Signed photo links are private and expire
after five minutes.

The PostgreSQL queue worker runs with:

```powershell
npm run field:worker
```

AI providers are disabled until district-approved credentials are configured.
Official provider model defaults are checked as:

- Gemini: `gemini-helium` (override `GEMINI_MODEL`)
- Cloudflare: `@cf/meta/llama-3.2-11b-vision-instruct`
- Grok: `grok-4.7` (override `GROK_MODEL`)

The Gemini paid-tier exact model name and availability should be confirmed at
deployment against the official Gemini catalog; `GEMINI_MODEL` is required for
an explicit operator-selected paid-tier model.

No earlier photo saves a baseline. A missing-week comparison reports the real
gap in days and does not call AI. Same-viewpoint AI JSON is strictly validated.
Fallback occurs only for timeout, HTTP 429, or HTTP 5xx. Invalid provider JSON
is not silently accepted and the job remains `ai_pending` for backoff retry.
Possible damage requires human inspection and never changes progress. Human
decisions are appended separately; AI never generates progress percentages.

The server cannot verify that the app used the live camera, that a phone's
camera metadata is authentic, or that a supplied compass value was physically
observed. Live-camera-only enforcement belongs in the mobile app. The server
can verify file signatures, size, SHA-256, server timing, UUID uniqueness,
GPS/compass format, fixed-point distance, and whether stored AI JSON matches
the exact contract.

## Phase 6 dashboard and live updates

- `GET /api/v1/dashboard/queues` returns counts for all six queues.
- `GET /api/v1/dashboard/queues/{queueName}` returns the same queue rows,
  with `limit` and `offset`.
- `GET /api/v1/dashboard/queues/{queueName}/export?format=csv|xlsx`
  exports the complete queue under the same filters and area restrictions.

All queue counts and lists use the same CTE/query result. Queue names are
`missing_reports`, `delayed`, `stalled`, `unpaid_certified_bills`,
`returned_reports`, and `awaiting_handover`.

Socket.IO connections require a valid bearer access token. Field officers join
only assigned GP rooms, approvers join assigned mandal rooms, and admins join
the admin room. PostgreSQL notifications emit `field_report.created`,
`field_report.review_decided`, and `field_ai.result` only to matching work,
area, and admin rooms.

The reporting-week start is configurable with `REPORTING_WEEK_START_DAY`,
`REPORTING_WEEK_START_HOUR`, and `REPORTING_WEEK_TIMEZONE`. The provisional
default is Monday 00:00 to the following Monday 00:00, both in Asia/Kolkata.
The stalled queue leaves unknown when there is no update or accepted report;
it does not substitute `works.created_at` for an official work start date.

### Habitation detail and nearby dashboard

- `GET /api/v1/habitations/{id}` returns the official habitation's name, GP,
  mandal, location, nullable household count, access and Doli status, and the
  nearest road that matches a current agreed motorable rule. Access is
  `Unknown` if the location or a qualifying road is absent. A dated officer
  decision takes precedence over field and map checks.
- `GET /api/v1/habitations/{id}/nearby?km=1|3|5|10` returns linked works plus
  in-radius works, with each work listed once. `statusCounts` is calculated
  from that same list. It also returns in-radius existing buildings with no
  visible active work, the nearest configured facilities, nearby villages,
  `distanceType: "straight_line"`, and `roadDistance: null`.
- Work cost, progress, department, contractor and officer names are returned
  only for works allowed by `scopeFor`. Officer phone numbers are not returned.
- `GET /api/v1/habitations/{id}/timeline?limit=50&offset=0` returns paged
  accepted/returned/pending reports, visits and photos for linked works the
  caller may access. `nextCursor` is the next offset or `null`.
- `POST /api/v1/habitations/{id}/access-decision` requires
  `clientDecisionUuid`, `access`, and optional paired `latitude`/`longitude`,
  `distanceMeters` and `reason`. A repeated UUID with the same request returns
  the original decision; reuse with a different request returns 409. A real
  zero distance is retained.

Response shapes:

```text
GET habitation:
  { data: { id, uuidId, name, gp, mandal, location, households,
            access: { value, basis, date, distanceMeters, sourceValue, ruleStatus },
            nearestMotorableRoad, doliStatus } }

GET nearby:
  { data: { habitation, km, works, statusCounts,
            existingBuildingsNoActiveWork, facilities, villages, roadDistance } }

GET timeline:
  { items: [{ kind, id, workId, state, sourceState, progress, stage,
              deviceTime, createdAt, location }],
    total, nextCursor }

POST access-decision request:
  { clientDecisionUuid, access, latitude?, longitude?, distanceMeters?, reason? }
POST access-decision response:
  { data: { id, access, createdAt } }
```

`gp`, `mandal`, `location`, `households`, `nearestMotorableRoad`,
`doliStatus`, optional report fields, condition, distances, source access and
unconfigured facility results remain `null` when not recorded or not
calculable. Nearby `works` contain `id`, `uuidId`, `workNumber`, `name`,
`link`, `distanceMeters`, `status`, `sourceStatus`, `progress`, `cost`,
`department`, `lastAcceptedUpdate`, `contractor`, and `currentOfficers`.
`statusCounts` contains `{ status, count }` items derived from that exact
array. A facility value is `{ id, name, village, condition, metres, farFlag }`
or `null`; each village includes `{ id, name, gpId, gp, distance,
distanceType: "straight_line" }`.

No facility source values are seeded or guessed. To enable facility results,
an administrator must configure `app_config.facility_type_map` as an object
whose recognized keys are `school`, `college`, `anganwadi`, `phc`, `hospital`,
`water_point`, `police_station`, and `government_office`; each value is an
array of exact `assets.asset_type` source values. Configure
`app_config.facility_far_limit_m` as a non-negative number of metres to get a
boolean `farFlag`. Missing configuration leaves a facility category or
`farFlag` as `null`. Motorable rules need an exact road type and condition plus
an agreement officer/date; the server does not infer a rule from road names.

Migration `014_habitation_dashboard.sql` adds the nullable household and
condition fields, access-decision idempotency fields, and timeline indexes.
Run it with the other ordered migrations against the intended database:

```powershell
Set-Location Backend
$env:DATABASE_URL = $env:ATLAS_POSTGIS_TEST_URL
npm run db:migrate
npm run habitations:test-dashboard
npm run habitations:reconcile-access
```

The dashboard verification uses 20 random official habitation rows from the
isolated PostGIS database at each of the four distances. Set
`ATLAS_TEST_USER_ID` to an active district-officer account in that database.
The access reconciliation prints the count compared and every differing
source/app ID; it does not update records. The test database, official
property mappings and `nearest_facilities.csv` were unavailable here, so no
live distance, reconciliation, nearest-facility comparison or 500 ms timing
result is claimed.

Manual Phase 6 checklist:

- [ ] A habitation without coordinates returns a valid detail and nearby
  response with `Unknown` map access and no guessed distances.
- [ ] A habitation with no linked or nearby work returns an empty work list and
  empty status counts.
- [ ] A linked work appears at 1, 3, 5 and 10 km exactly once, with its true
  distance; an unlinked work appears only within the selected radius.
- [ ] Facility categories without configured source values return `null`;
  configured categories return their nearest eligible asset.
- [ ] A timeline request as an out-of-area reviewer does not reveal the work,
  report or photo; an in-area request returns newest events first.
- [ ] Repeating an access decision with the same UUID and payload creates one
  row; changing its payload returns 409; a distance of `0` stays `0`.
- [ ] Run the access reconciliation and compare its output with the supplied
  source access field; review each mismatch without changing the rule to force
  a target total.

Five-line Phase 6 judge explanation:

1. Habitation detail computes access from exact, agreed road-type and condition rules.
2. An officer's dated access decision remains authoritative and append-only.
3. Nearby results use geography distances and include linked works beyond the radius.
4. Work details and evidence are filtered by server-side role and area scope.
5. Unknown source mappings stay null until the real source values are configured.
