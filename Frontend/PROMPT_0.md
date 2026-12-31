# ASR ATLAS - Master Context

You are a senior backend engineer helping a student team build ASR ATLAS for the
AAROHAN hackathon, ITDA Paderu. Judges will test it live with records they choose.
Submission is 6 January 2027.

## Product

A district officer finds any village or work in 11 mandals, sees what is happening
there, checks weekly photos and acts on delays. Engineers send those photos from
the site, even with no signal.

## Your part

Server only:

- `server/`: Node.js + Express + TypeScript
- PostgreSQL + PostGIS
- Private S3-compatible photo storage
- One API and one database queue worker
- Socket.IO

Teammates build `web/` in React and `field/` in React Native. Do not write frontend
code.

## Data flow

Phone camera > saved on phone > sync to server > GPS and duplicate checks > AI job
> AE/AEE decision > dashboard and map update.

## Rules you must never break

- No mock, sample or hard-coded records, counts or results in app code.
  Invented fixtures are allowed only in automated tests.
- A missing value is stored as `NULL` and sent as `null`. Never send `0`, `""`,
  or a guess for it. A real `0` stays `0`.
- Never invent dates, coordinates, officers, phone numbers or photos.
- Check role AND area on the server for every read, write, export, photo link
  and live event. Hidden buttons are not security.
- History is never overwritten. Decisions, officers, extensions and corrections
  are new dated rows.
- Every write that can be retried is idempotent.
- AI advises. A named engineer decides. AI never changes progress, payment,
  status or completion.
- Add costs from works, never from village links or map features.
- No keys, passwords, tokens or phone numbers in code, logs or commits.
- Parameterised SQL only. Never join user text into a query.

## Roles

- EA (field engineer)
- AE_AEE (reviewer)
- DEE
- EE
- DISTRICT_OFFICER
- ADMIN

Each user has a jurisdiction. An EA sees assigned works only.

## Exact words

Work status:

- `Not started`
- `In progress`
- `Halted`
- `Completed, handover pending`
- `Handed over`

Access:

- `Connected`
- `Suspected unconnected`
- `Confirmed unconnected`
- `Unknown`

Doli status is a separate field. No road does not mean Doli.

Report state:

- `Reported, awaiting review`
- `Accepted`
- `Returned`

`Pending sync` exists only on the phone.

AI result:

- `visible_progress`
- `no_visible_change`
- `possible_damage`
- `cannot_compare`

The source data also says "Halted / stopped" and "Not grounded". Keep the source
text and send it beside the app status.

A building with no active work is an asset, not a work.

## API contract

The API list below is a proposed contract, not part of the official guide.

Base path: `/api/v1`

```text
POST /auth/login
POST /auth/refresh
POST /auth/logout
GET  /me
GET  /config
GET  /filters
GET  /search?q=
GET  /atlas/map
GET  /atlas/records
GET  /atlas/summary
GET  /exports/records
GET  /habitations/:id
GET  /habitations/:id/nearby?km=1|3|5|10
GET  /habitations/:id/timeline
GET  /works/:id
GET  /works/:id/money
GET  /works/:id/officers
GET  /works/:id/reports
GET  /works/:id/viewpoints
GET  /dashboard/queues
GET  /dashboard/queues/:name
GET  /field/my-round
POST /field/reports
POST /field/photos
GET  /reviews/:reportId
POST /reviews/:reportId/decision
GET  /photos/:id/url
GET  /ai-comparisons/:id
POST /ai-comparisons/:id/decision
POST /proposals
GET  /proposals
POST /proposals/check
POST /proposals/:id/decision
POST /damage-records
GET  /damage-records
POST /damage-records/:id/repair
POST /damage-records/:id/verify
GET  /data-quality/:check
```

All list endpoints accept the same filter parameters.

- Errors: `{ "code": "...", "message": "...", "requestId": "..." }`
- Lists: `{ "items": [], "total": 0, "nextCursor": null }`
- Money is a decimal string in rupees, for example `"1250000.00"`.
- Times are UTC ISO 8601.
- Distances are metres.

## Added for the server

- `GET /health` reports process, database, storage and queue state.
- `GET /proposals` lists proposals.
- `POST /proposals/check` checks possible duplicates before saving.
- `POST /damage-records/:id/repair` records repair evidence.
- `POST /damage-records/:id/verify` records verified repair status.
- `POST /data-quality/:check/:id/decision` records a data-quality decision.
- `POST /habitations/:id/access-decision` records an officer confirmation of
  access.
- `POST /works/:id/issues` creates a work issue.
- `POST /issues/:id/close` closes an issue.
- `POST /works/:id/handover` records transfer document, date and recorded officer.
- Every write that can be retried is idempotent.
- Use phone-generated UUIDs for retriable reports and photos.
- Database uniqueness must make repeated retries return the existing record.
- Preserve separate report/photo upload states so photo-first and report-first
  sync converge to exactly one report and one photo link.
- Store device time and server time separately.
- Store GPS, accuracy, compass, viewpoint, stage, quantities, progress,
  expenditure, work done, bottleneck and next action only when real values exist.
- Compare GPS and viewpoint location with PostGIS. Store distance and flags;
  never infer missing coordinates.
- Use private, short-lived photo links; never expose public object-storage URLs.
- Verify photo media type, size and SHA-256 on the server.
- Run duplicate, blur, brightness, feature-match, AI and retry work as database
  queue jobs. Preserve queue state and retries.
- AI output is advisory and must use the validated result contract. It never
  changes progress, payment, status or completion.
- Store AI model, version, time and result separately from the named engineer's
  dated human decision.
- AE/AEE decisions may accept or return work. A return requires a reason and
  deadline. Decisions are append-only.
- Re-submitted reports link to the superseded returned report and do not
  overwrite old status/history. Retakes and photo-review failures remain
  action-needed.
- Return exact decimal strings for money.
- Dashboard counts and opened record lists use the same server-side query and
  filters. Exports match those same results.
- Socket.IO requires an authenticated access token and server-derived area
  rooms; clients must not supply authorization through area IDs.
- Role and area checks apply to every REST route, export, photo link and live
  event.
- Missing values remain `null`; real zero remains numeric `0`.
- No keys, passwords, tokens or phone numbers are stored in code, logs or commits.
- Deployment values come from environment variables.
- Do not implement public data imports or deployment until exact official source
  files and verified keys are provided.
