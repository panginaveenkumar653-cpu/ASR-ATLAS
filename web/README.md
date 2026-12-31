# ASR ATLAS, website for officers

React, strict TypeScript, Vite, TanStack Query, Zod and Tailwind. It holds no sample records.

## Run

Needs Node.js 24.15 or newer. In PowerShell:

    cd web
    npm install
    Copy-Item .env.example .env
    npm run dev

| Command | Does |
|---|---|
| `npm run typecheck` | Strict type check |
| `npm test` | Unit tests |
| `npm run test:e2e` | Browser tests, in the Microsoft Edge already on Windows |
| `npm run build` | Type check, then production files in `dist/` |

With `VITE_API_URL` empty, the website calls `/api/v1` on its own address, and the dev server passes that to
`API_PROXY_TARGET` (`http://localhost:4000` if empty). This needs no CORS and is the simplest setup online too.

## Folders

| Folder | Holds |
|---|---|
| `src/api` | The client, error wording and Zod schemas |
| `src/features/<name>` | One folder per feature. `auth` has sign-in, roles and the menu |
| `src/components` | Shared components |
| `src/lib` | Formatting, agreed words and settings |
| `src/routes` | Addresses and general pages |
| `e2e` | Browser tests |

Colours are defined once, in `src/index.css`.

## What the API must send for this step

The brief names the endpoints but not every field. **These are assumptions for the backend teammate to confirm.**

| Call | Assumed |
|---|---|
| `POST /auth/login` | Body `{ "username", "password" }`. Sets httpOnly cookies. 401 if wrong. The reply body is not read |
| `POST /auth/refresh` | No body. Renews the cookies. 401 if the session is over |
| `POST /auth/logout` | No body. Ends the session on the server and removes the cookies |
| `GET /me` | `{ "id": string, "name": string or null, "role": "EA" … "ADMIN", "jurisdiction": { "name": string or null } or null }` |
| `GET /config` | At least `{ "releaseVersion": string or null, "cutOffDate": "YYYY-MM-DD" or null }` |
| CSRF | If used, send the token in the header `X-CSRF-Token` on a reply such as `GET /me`. The site returns it in the same header on every POST |

- Cookies need `HttpOnly`, `Secure` and `SameSite=Lax`.
- If the API is on another origin, allow that origin with credentials, and expose `X-CSRF-Token`.

## What the API must send for the atlas

**Assumptions for the backend teammate to confirm.** Every atlas call gets the same query, built in one place
(`buildQuery` in `src/features/atlas/model.ts`):

    mandal gp department workType grant year contractor officer status access
    noLinkedWork=true  noRoadWork=true  layers=habitations,roads,structures

`layers` says which kinds of record to include, so it changes the totals too. **Build the SQL condition in one
function and use it for all four calls.** That is what makes the totals equal.

| Call | Reply |
|---|---|
| `GET /filters` | One list for each filter name: `{ "mandal": [{ "value", "label" }], "gp": [{ "value", "label", "mandal" }], … }`. A GP's `mandal` is the mandal's `value`. `label: null` means not recorded. `[]` means no data |
| `GET /atlas/summary?<query>` | `{ "total", "mapped", "unmapped" }`, where mapped + unmapped = total |
| `GET /atlas/map?<query>` | GeoJSON FeatureCollection, asked once for each layer. `Point`, `LineString` or `MultiLineString`. `properties` is a Record |
| `GET /atlas/records?<query>&cursor=` | `{ "items": [Record], "total", "nextCursor" }`. With `mapped=false`, only unmapped records and their total |
| `GET /exports/records?<query>` | CSV of every matching record, with the header `X-Total-Count` |
| `GET /search?q=` | `{ "items": [ { "kind": "village", "work", "road" or "building", …Record } ] }`, about 10, best first |

A Record has every field below. Use `null` for what is not recorded.

    { "layer": "habitations" | "roads" | "structures", "id", "name", "type", "villages": [text],
      "gp", "mandal", "status", "sourceStatus", "access", "workId" }

- `status` uses the agreed words, or `Existing, no active work`. `sourceStatus` is the text in the source data.
- `workId` is `null` if the record is not a work. The page then has no "Open work" button.
- **One road is one record**, however many villages it serves. List them in `villages`; do not repeat the road.
- Keep `/atlas/map` small: turn on gzip, and simplify road lines (`ST_SimplifyPreserveTopology`).
- The export file must begin with lines for the filters, the total, the release version and the export time, then
  the column names. Only the server can write these correctly. Start text cells that begin with `=`, `+`, `-` or `@`
  with an apostrophe, so Excel does not run them.
- If the API is on another origin, expose `X-Total-Count`.

## What the API must send for the village page

**Assumptions for the backend teammate to confirm.** Every field below must be there. Use `null` for what is not
recorded. All distances are in metres. `roadMetres` and `isVeryFar` may be left out.

**`GET /habitations/:id`** (403 if outside the officer's area, 404 if there is no such village)

    { "id", "name", "gp", "mandal", "location": { "latitude", "longitude" } | null,
      "access", "mapCheck": { "access", "checkedAt" } | null,
      "accessDecisions": [ { "id", "access", "note", "decidedBy", "decidedAt" } ],     newest first
      "canDecideAccess": true | false, "doliStatus",
      "nearestRoad": { "name", "surface": "BT" | "CC" | "WBM", DISTANCE } | null,
      "facilities": [ { "type", "nearest": { "id", "name", "village", "condition", "location", DISTANCE } | null } ],
      "nearestVillages": [ { "id", "name", "gp", "mandal", "access", "location", DISTANCE } ] }

    DISTANCE = "straightMetres", "roadMetres", "isVeryFar"
    type     = school college anganwadi phc hospital water_point police_station government_office

- `access` is the current status. `mapCheck` is what the map calculation found, and stays beside the field checks.
- `nearest: null` means that no record of that type exists. Never send 0 for it.
- Leave out buildings that are under construction. The page does not add them back.
- `isVeryFar` is decided by the API.

**`GET /habitations/:id/nearby?km=1|3|5|10&cursor=`**

    { "counts": { "completed", "inProgress", "halted", "notStarted", "existing", "notRecorded" },
      "items": [ Record, plus "relation": "linked" | "nearby", "department", "progressPercent", "cost": "1234567.50",
                 "isOverdue", "lastUpdateAt", DISTANCE, "geometry": GeoJSON geometry | null,
                 "people": { "contractor", "ea", "aeAee", "dee", "ee" } ],              each { "name", "phone" } | null
      "total", "nextCursor" }

- Count each item once: `completed` is both `Completed, handover pending` and `Handed over`. The six counts add up
  to `total`. Every page of the list repeats the same `counts` and `total`. The site compares them with the list
  and shows a warning if they differ.
- The site asks for every page, because it sorts and filters the whole list. Pages of 100 or more keep this quick.
- Include every work linked to the village only if it is inside the distance.

**`GET /habitations/:id/routes`** (new, not in the brief). The way along the road lines to the nearest PHC and school.

    { "items": [ { "type": "phc" | "school", "facilityId",
                   "route": { "state": "connected", "roadMetres", "startGapMetres", "geometry": LineString | MultiLineString }
                          | { "state": "not_connected" } | null } ] }

- `facilityId` is the `id` of the same facility that `facilities` names as the nearest. Another one is not shown.
- Send `connected` only when the road lines join up all the way. `not_connected`: they were checked and do not join.
  `null`: not checked yet. Never join two lines over a gap to make a route.
- `startGapMetres` is the straight line from the village to where the road begins. The page shows it, because for a
  village that is cut off this is the hard part.
- For a PHC and a school, the page now ignores `roadMetres` in `facilities`.

**`GET /habitations/:id/timeline?cursor=`**, newest first

    { "items": [ { "id", "happenedAt", "engineer", "workId", "workName", "note", "reportState",
                   "photos": [ { "id", "takenAt", "viewpoint" } ] } ], "total", "nextCursor" }

**`GET /photos/:id/url`**: `{ "url" }`, valid for at least 5 minutes.

**`POST /habitations/:id/access-decision`**: body `{ "access": "Connected" | "Confirmed unconnected", "note" }`. The
server adds the officer and the date, and adds a new row. It never changes an old one.

## What the API must send for the access priority list

**`GET /access-priority?mandal=&gp=&cursor=`** (new, not in the brief). Best first. The officer's area applies, 403 for EA.

    { "weights": { "approved": true | false, "approvedBy", "approvedAt",
                   "items": [ { "factor": "distance" | "doli" | "households" | "facilities", "weight": 35, "rule" } ] },
      "items": [ { "rank", "id", "name", "gp", "mandal", "access", "score", "confidence": "high" | "medium" | "low" | null,
                   "reasons": { "distance":   { "straightMetres", "points" },          to the nearest BT, CC or WBM road
                                "doli":       { "status", "points" },
                                "households": { "count", "points" },
                                "facilities": { "phcMetres", "schoolMetres", "points" } } } ],      straight lines
      "total", "nextCursor" }

- The server works out the score and the rank. The page shows them and never makes its own.
- Send each factor once. The weights are percentages and add up to 100. `rule` says in words how the points are given.
- Anything but `"approved": true` shows "Draft weights, not yet agreed".
- **A missing value is `null`, and so are its points.** Leave it out of the score, lower `confidence`, and never count it
  as 0. The page names what is missing, and warns if a missing value has points or the confidence still says high.

## 3D terrain

Set `VITE_TERRAIN_URL` to a TileJSON file of a height source (raster-dem) that the district has approved, then build again:

    { "tilejson": "3.0.0", "tiles": ["https://…/{z}/{x}/{y}.png"], "encoding": "terrarium" | "mapbox",
      "tileSize": 256, "minzoom": 0, "maxzoom": 12, "attribution": "…" }

The file and its tiles must allow this website by CORS. Heights are drawn true, not stretched. The map goes back to flat, with
a message, if the source fails, has nothing for the area, or the device draws fewer than 8 frames a second while it tilts.

## What the API must send for the work file

**Assumptions for the backend teammate to confirm.** Every field must be there. Use `null` for what is not recorded.
PERSON is `{ "name", "phone" }` or `null`. Money is decimal text, such as `"1250000.50"`.

**`GET /works/:id`** (403 outside the officer's area, 404 if there is no such work)

    { "id", "originalId", "name", "layer": "roads" | "structures", "type", "department", "status", "sourceStatus", "scope",
      "villages": [ { "id", "name", "gp", "mandal", "access", "location": { "latitude", "longitude" } | null } ],
      "geometry": GeoJSON geometry | null,
      "accepted": { "stage", "progressPercent", "updatedAt", "quantities": [ { "item", "done", "planned", "unit" } ] } | null,
      "actionOwner": PERSON, "contractor": PERSON,
      "grant": { "name", "reference", "year": "2026-27" } | null,
      "sanction": { "reference", "date", "amount" } | null, "agreement": { "reference", "date", "value" } | null,
      "dates": { "start", "originalTarget", "completed",
                 "extensions": [ { "id", "newTarget", "approvedAt", "approvedBy", "reference", "reason" } ] },     oldest first
      "issues": [ { "id", "reason", "owner": PERSON, "openedAt", "dueDate", "daysOpen", "isOverdue", "status": "open" | "closed",
                    "closedAt", "closedBy", "closureProof", "canClose" } ],
      "handover": { "documentReference", "handoverDate", "recordedBy", "recordedAt" } | null,
      "fieldNotes": { "text", "extracted": [ { "id", "label", "value", "isVerified", "verifiedBy", "verifiedAt" } ] } | null,
      "actions": { "canAddIssue", "canRecordHandover", "issueOwners": [ { "id", "name", "role" } ] } }

- `accepted` holds only what a reviewer has accepted. A report that waits for review must not change it.
- A shared road is one work with all its villages and one agreement value. Do not divide or repeat the cost.
- `dates.extensions` holds approved extensions only. Never change `originalTarget`.
- `issues` holds the closed ones too.

**`GET /works/:id/money`**

    { "bills": [ { "id", "number", "date", "certifiedAmount", "netPassed", "desk",
                   "payments": [ { "id", "reference", "date", "amount" } ] | null } ],
      "uncertifiedClaims": [ { "id", "reference", "date", "amount", "desk" } ] }

- `payments: []` means that no payment was made. `payments: null` means that it is not recorded. **The difference
  matters:** the first gives a pending amount, the second gives "Cannot calculate".
- The site calculates `netPassed` minus the payments, for each bill. Put a claim that is not certified only in
  `uncertifiedClaims`.

**Lists**, each `{ "items", "total", "nextCursor" }`

| Call | Item |
|---|---|
| `GET /works/:id/officers` | `{ "id", "role": "EA", "AE_AEE", "DEE" or "EE", "name", "phone", "from", "to", "isCurrent" }`, past officers included |
| `GET /works/:id/viewpoints` | `{ "id", "name", "photos": [ { "id", "takenAt", "reportState" } ] }` |
| `GET /works/:id/reports` | `{ "id", "weekOf", "reportedAt", "engineer", "state", "stage", "progressPercent", "note", "reviewedBy", "reviewedAt", "reviewNote", "comparisons": [ { "id", "viewpoint", "result", "decision": { "decision", "decidedBy", "decidedAt", "note" } or null } ] }` |

**Actions.** The server checks the role and area again, adds the officer and the time, and adds a row. It never
overwrites one.

| Call | Body |
|---|---|
| `POST /works/:id/issues` | `{ "reason", "ownerId", "dueDate": "YYYY-MM-DD" }`. `ownerId` is one of `issueOwners` |
| `POST /issues/:id/close` | `{ "closureProof" }` |
| `POST /works/:id/handover` | `{ "documentReference", "handoverDate": "YYYY-MM-DD" }`. Nothing else may set "Handed over" |

## What the API must send for the dashboard

**Assumptions for the backend teammate to confirm.**

**`GET /config`** also needs `"reportingWeek": { "from": "YYYY-MM-DD", "to": "YYYY-MM-DD" }`: the first and last day of
the current reporting week. The site never works out a week by itself.

**`GET /dashboard/queues?<filters>`**: all figures in one reply, so that they belong together. `<filters>` are the
atlas filters without `layers`.

    { "queues": [ { "name", "count", "oldestDays", "oldestOwner": name | null, "rule": text | null } ],      all six
      "totalWorks", "statuses": [ { "status": one of the five | null, "count" } ],                 all five, also with 0
      "mandals": [ { "value", "label", "works", "queues": { queue name: count, … } } ] }

    queue names = missing-reports delayed-works stalled-works unpaid-bills returned-reports awaiting-handover

- Send one row for each mandal in the officer's area, also when its numbers are 0. `value` is the mandal's value in
  `GET /filters`.
- `rule` is the queue's rule in plain words, such as "Target date passed and not complete". **ITDA must agree each rule.**

**`GET /dashboard/queues/:name?<filters>&workStatus=&cursor=`**: `{ "items": [ROW], "total", "nextCursor" }`, most overdue
first. `:name` is one of the six, or `works` for every work. Only `works` gets `workStatus`: one of the five words, or
`none` for a status that is not recorded.

    ROW = { "id": unique in the list, "workId", "layer": "roads" | "structures", "name", "type", "villages": [text], "mandal",
            "status", "sourceStatus", "reason", "owner": PERSON, "daysOverdue", "nextAction",
            "week": { "from", "to" }, "assignedNow": PERSON,           only in missing-reports
            "bill": { "number", "pending" } }                          only in unpaid-bills

- **One number counts one row.** Missing reports counts missed visits, so two missed weeks are two rows. Unpaid bills
  counts bills.
- In `missing-reports`, `owner` is the person who was responsible **in that week**, from the dated officer rows.
  `assignedNow` is today's person.
- **Write one SQL function for each queue**, with the filters and the officer's area as input. The count is
  `count(*)` of it, the list is one page of it, and the export is all of it. Then they cannot differ.

**`GET /exports/records?queue=:name&<filters>&workStatus=`**: the same rows as CSV, with `X-Total-Count`.

### Live updates (Socket.IO)

- Path `/socket.io` on the address of the API. Read the session cookie in the handshake, and refuse the connection
  without a valid session. Behind Nginx, pass the WebSocket upgrade on.
- Put each officer in a room for their area. After a report is accepted **and saved**, send `report:accepted` to the
  rooms that may see it. No content is needed: the site does not read it, and asks the API for the numbers.
- Close the connection when the officer signs out, or when their role or area changes.

## What the API must send for a review (photos and report)

**Assumptions for the backend teammate to confirm.**

**`GET /reviews/:reportId`**

    { "id", "state": report state, "week": { "from", "to" } | null, "submittedBy": { "id": user id, "name" }, "syncedAt",
      "work": { "id", "name", "layer": "roads" | "structures", "type", "villages": [text], "mandal", "status", "geometry": GeoJSON | null },
      "report": VALUES, "lastAccepted": VALUES | null,
      "viewpoints": [ { "id", "name", "current": PHOTO | null, "lastAccepted": PHOTO | null } ],      every viewpoint of the work
      "decision": { "result": "Accepted" | "Returned", "decidedBy", "decidedAt", "reason", "deadline" } | null,
      "canDecide": true | false }

    VALUES = { "reportedAt", "stage", "progressPercent", "expenditure": "1250000.50", "workDone", "bottleneck", "nextAction",
               "quantities": [ { "item", "done", "planned", "unit" } ] }
    PHOTO  = { "id", "viewpointId", "reportState", "takenBy", "takenAt": device time, "syncedAt",
               "location": { "latitude", "longitude" } | null, "accuracyMetres", "distanceMetres", "nearestPoint": location | null,
               "checks": [ { "kind", "match": { "takenAt", "workId", "workName", "isSameWeek" } | null } ] | null }
    kind   = exact_duplicate very_similar wrong_side blurred dark far_from_site

- `lastAccepted` of a viewpoint is the newest photo of the **same viewpoint** from an **accepted** report. The site refuses
  to show one with another `viewpointId` or state.
- `checks: []` means the checks ran and found nothing. `null` means they did not run.
- `distanceMetres` and `nearestPoint` are measured from the building, or from the nearest part of the road (PostGIS
  `ST_Distance` and `ST_ClosestPoint`).
- `expenditure` is the total so far, not only this week's. If there is no bottleneck, store "None"; `null` is "Not recorded".

**`POST /reviews/:reportId/decision`** with `{ "decision": "accept" }` or
`{ "decision": "return", "reason", "deadline": "YYYY-MM-DD" }`

- In one transaction, store the decision only if there is none yet. Otherwise answer **409** and change nothing.
- Answer **403** if the officer submitted the report, or if their role or area does not allow it.
- After an accept is saved, send `report:accepted`.

**`GET /photos/:id/url`**: `{ "url" }`, a link that works for about 5 minutes, new at each call. When a photo does not load,
the site asks for one new link by itself.

## What the API must send for proposals, road damage and data quality

**Assumptions for the backend teammate to confirm.** Lists are `{ "items", "total", "nextCursor" }`. Every decision
answers **409** if one is already stored, and changes nothing. PLACE is `{ "latitude", "longitude" }`.

### Proposals

| Call | Body or reply |
|---|---|
| `POST /proposals/check` | Body `{ "name", "mandal", "gp", "latitude", "longitude" }`; mandal and GP are values of `/filters`. Reply `{ "items": [ { "id", "kind": "village" or "proposal", "name", "gp", "mandal", "distanceMetres" } ] }`, nearest first. Compare names loosely, and include waiting proposals |
| `POST /proposals` | The same, with `"locationSource": "device" or "map", "accuracyMetres", "households", "reason", "differentFrom": [ { "kind", "id" } ], "differentReason"` |
| `GET /proposals?state=` | `{ "id", "name", "gp", "mandal", "households", "reason", "state": "Waiting", "Approved" or "Rejected", "location": PLACE with "source" and "accuracyMetres", "proposedBy", "proposedAt", "differentFrom": [ { "id", "kind", "name", "gp", "distanceMetres" } ], "differentReason", "decision": { "note", "decidedBy", "decidedAt" } or null, "canDecide" }` |
| `POST /proposals/:id/decision` | `{ "decision": "approve" or "reject", "note" }` |

- **`POST /proposals` must run the duplicate check again.** If it finds one that is not in `differentFrom`, answer 409.
- Keep proposals in their own table. Add the habitation only on approval, so no count can include a waiting one.

### Road damage

| Call | Body or reply |
|---|---|
| `GET /filters` | Also `"passability": [ { "value", "label" } ]`. `officer` is used for the owner |
| `POST /field/photos` | Form data: `file` and `purpose` (`damage` or `repair`). Reply `{ "id" }` |
| `POST /damage-records` | `{ "roadId", "description", "passability", "ownerId", "deadline", "photoIds" }` with `"from": PLACE, "to": PLACE` or `"fromChainageMetres", "toChainageMetres"` |
| `GET /damage-records?state=&id=&workId=&<atlas filters>` | DAMAGE. `state`: `not_closed`, `awaiting_check`, `closed`, or left out for all |
| `POST /damage-records/:id/repair` | `{ "note", "photoIds" }` |
| `POST /damage-records/:id/verify` | `{ "repairId", "result": "pass" or "fail", "note" }` |

    DAMAGE = { "id", "state": "Open" | "Repaired, awaiting check" | "Closed",
               "road": { "id", "workId", "name", "type", "villages", "mandal" }, "from": PLACE | null, "to": PLACE | null,
               "fromChainageMetres", "toChainageMetres", "geometry": GeoJSON line of the stretch | null,
               "description", "passability": label, "photos": [ { "id", "takenAt" } ], "owner": PERSON, "deadline", "isOverdue",
               "reportedBy", "reportedAt", "canRepair", "canVerify",
               "repairs": [ { "id", "note", "photos", "repairedBy": { "id": user id, "name" }, "repairedAt",
                              "check": { "result": "Passed" | "Failed", "note", "checkedBy", "checkedAt" } | null } ] }

- `geometry` comes from `ST_LineSubstring` on the road line. Without it the damage is listed, but not drawn.
- **`/verify` answers 403 to the person who made the repair.** A failed check opens the record again and keeps its row.

### Data quality

Checks: `repeated-ids duplicate-lines missing-road-names unmatched-works unmapped-records note-values`

| Call | Body or reply |
|---|---|
| `GET /data-quality/:check?state=` | Items to decide, or with `state=decided` the decided ones |
| `POST /data-quality/:check/:id/decision` | `{ "decision": "confirm", "reject" or "correct", "oldValue", "newValue", "reason" }` |
| `GET /exports/records?check=:check&state=` | The same list as CSV, with `X-Total-Count` |

    ITEM = { "id", "records": [ { "id", "workId", "layer", "name", "type", "villages", "gp", "mandal", "lengthMetres" (lines only) } ],
             "label", "oldValue", "noteText", "suggestion": { "villageId", "name", "gp", "mandal", "distanceMetres" } | null,
             "history": [ { "id", "decision", "oldValue", "newValue", "user", "reason", "at" } ], "canDecide" }

- The number on a tab is the `total` of its list, so there is no separate count call.
- `newValue` is the village ID for a confirmed link, and "latitude, longitude" for a location. Otherwise it is text, or null.
- If `oldValue` is no longer the stored value, answer 409.
- Rejecting a suggested village does not match the work. Keep it in `unmatched-works`, with the row in `history` and the next nearest
  village, or null, as `suggestion`.
- Until officials confirm that two lines are two roads, add their length to totals once.

## Check the totals and 22 random villages on the real server

This signs in and compares the count, map summary, list and export totals for no filter, one mandal, one status
and one department. Then it opens two random villages in each of the 11 mandals, and compares the graph with the
list at 1, 3, 5 and 10 km. It also compares the six dashboard numbers with their lists and exports. It only reads. In PowerShell:

```powershell
$login = Get-Credential
$env:ATLAS_URL = 'https://YOUR-SERVER'
$env:ATLAS_USER = $login.UserName
$env:ATLAS_PASSWORD = $login.GetNetworkCredential().Password
$env:ATLAS_RELEASE_TOTAL = 'TOTAL-IN-THE-APPROVED-RELEASE'
npx playwright test real-server
Remove-Item Env:ATLAS_PASSWORD
```
