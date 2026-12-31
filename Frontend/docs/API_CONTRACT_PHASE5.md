# API contract, Phase 5 (Android field app and web review)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in the earlier contracts still apply: `null` for missing values, JSON numbers, base path
`/api/v1`, and a role and area check on every call.

## The rule that gives exactly one report

The phone makes a UUID for each report and sends it with `PUT`. The same UUID may arrive many times,
because a reply can be lost after the server has saved.

    INSERT INTO reports (report_id, ...) VALUES (...) ON CONFLICT (report_id) DO NOTHING

- `report_id` is the primary key. A repeat returns the first report's receipt with code 200.
- If the UUID belongs to another user, return 403 and change nothing.
- Reply only after the database transaction has finished **and** the photo is in storage. The phone
  deletes its photo when it gets the receipt.

## Phone endpoints

The phone uses `Authorization: Bearer <token>`, not a cookie. These requests do not need the
`X-ASR-Atlas` header. Tokens are random, stored hashed, can be cancelled, and have an expiry time.
Allow long enough for field trips without signal, for example 30 days.

| Method and path | Send | Reply |
|---|---|---|
| `POST /mobile/session` | `{ "username", "password" }` | `{ "token", "user": { "userId", "name", "role" } }` |
| `DELETE /mobile/session` | | 204 |
| `GET /mobile/works` | | Works download |
| `PUT /mobile/reports/:reportId` | Report as JSON | Receipt |
| `PUT /mobile/reports/:reportId/photo` | JPEG bytes, `X-Photo-SHA256` header | Receipt |

**Receipt:** `{ "reportId": string, "photoSha256": string or null }`. Send the SHA-256 (lowercase hex)
of the photo you hold, worked out by the server, or `null` if you have none yet. The phone treats the
report as sent only if this equals its own value.

**A report whose photo has not arrived is incomplete.** Do not show it to reviewers yet.

**Codes:** 401 the phone keeps everything and asks for sign-in. 400, 403, 409, 413, 415 and 422 mean
"do not retry by yourself": the phone keeps the report and shows it as not accepted. Any other failure
is retried. Allow photos up to about 10 MB.

### Works download

    {
      "distanceFlagMetres": number or null,
      "works": [ {
        "stableId", "recordKind", "name", "type", "villages", "status", "nextDueDate",
        "needsWeeklyPhoto": boolean,
        "geometry": GeoJSON Point, LineString or MultiLineString, or null,
        "viewpoints": [ {
          "viewpointId", "name", "instructions",
          "lastPhoto": { "photoId", "takenAt", "url" } or null
        } ],
        "returnedReports": [ { "reportId", "viewpointId", "reason", "deadline" } ]
      } ]
    }

- Only works assigned to this engineer now.
- `needsWeeklyPhoto` is `true` for ongoing and stalled works. The server decides, as it knows the statuses.
- `distanceFlagMetres`: the distance that counts as "far". **Your team must choose it.** With `null`
  the phone shows the distance but raises no flag.
- `lastPhoto` is the newest photo from that viewpoint that was not returned. `url` is a signed link to a
  copy about 1280 px wide, to save mobile data. `null` makes the next photo a baseline.
- `returnedReports` holds returned reports that have no replacement yet.

### Report

`workId`, `viewpointId`, `userId`, `recordedAt` (phone clock, ISO 8601), `utcOffsetMinutes`, `photoSha256`,
`isBaseline`, `comparedWithPhotoId`, `location` (`{ "latitude", "longitude", "accuracyMetres", "fixedAt",
"isMocked" }` or `null`), `distanceMetres`, `distanceFlag` (`near`, `far`, `not_checked`), `stage`,
`progressPercent`, `expenditureRupees`, `quantities` (`[{ "item", "quantity", "unit" }]`), `workDone`,
`noChangeReason`, `bottleneck`, `nextAction`, `replacesReportId`, `isTest`.

The server must not trust these without checking:

- Take the user from the token, not from `userId`. Check that the work is or was assigned to them.
- Save `receivedAt` from the server clock. The phone clock can be wrong, so keep both times.
- Work out distance and baseline again in PostGIS. Store the phone's values beside yours.
- Check that the file really is a JPEG and matches the hash.
- Keep `isTest: true` reports out of every official count.
- If photo is needed and `photoSha256` is `null`, return 422.

## Web review endpoints

| Method and path | Who | Reply |
|---|---|---|
| `GET /reviews?page&pageSize` | reviewer, own areas | `{ "total", "rows": [Review row] }`, waiting reports, oldest first |
| `GET /reviews/:reportId` | reviewer, own areas | Review |
| `POST /reviews/:reportId` | reviewer, own areas | Any JSON object |

- Review row: `reportId`, `work` (`{ "stableId", "recordKind", "name", "type", "villages" }`),
  `viewpointName`, `recordedAt`, `submittedBy` (name), `hasPhoto`, `distanceFlag`, `location`,
  `replacesReportId`, `isTest`.
- Review: the report fields above, plus `reportId`, `work`, `viewpointName`, `submittedBy`, `receivedAt`,
  `photo` (`{ "url" }` or `null`), `previousPhoto` (`{ "url", "takenAt" }` or `null`, same viewpoint
  only), `reviewState` (`submitted`, `accepted`, `returned`), `reviewReason`, `reviewDeadline`, `canReview`.
- Decision: `{ "decision": "accepted" or "returned", "reason", "deadline": "YYYY-MM-DD" }`. A return needs
  both reason and a deadline that is not in the past (400 otherwise). 409 if already decided.
- A returned report stays in the records. The new capture is a new report with `replacesReportId`.
- Add a history entry for every submission and decision.
- An engineer must not review their own report.
