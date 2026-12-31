# API contract, Phase 2 (Atlas)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in [Phase 1](API_CONTRACT_PHASE1.md) still apply: base path `/api/v1`, `null` for missing
values, test entries left out, one `stableId` per record, and the server checks role and area.
`habitationId` in Phase 1 is the habitation's `stableId`.

## One filter, four endpoints

Summary, features, records and export receive the same filter values. **Build the SQL condition in
one shared function and use it in all four.** That is what makes the counts match.

| Name | Meaning |
|---|---|
| `mandal`, `gp`, `department`, `workType`, `grant`, `year`, `contractor`, `officer`, `status`, `doli` | One `value` from filter options |
| `access` | `connected`, `suspected_unconnected`, `confirmed_unconnected`, `unknown` |
| `noLinkedWork=true` | Habitations with no linked road, structure or other work |
| `noRoadWork=true` | Habitations with no linked road work (they may have structures) |

Different filters combine with AND. The reserved value `_none` means "this field is not recorded".

Proposed meaning, **please agree this first**:
- `mandal` and `gp` apply to every record. A shared road matches if any village it serves matches.
- Work filters (department to status) also narrow villages: a village matches if at least one linked
  work meets *all* the chosen work filters.
- Village filters (`access`, `doli` and the two flags) also narrow roads and structures: a work
  matches if at least one village it serves matches.
- `noLinkedWork=true` therefore gives zero roads and structures.

## Endpoints

| Method and path | Reply |
|---|---|
| `GET /atlas/filter-options` | `{ "filters": { "<filter name>": [Option] } }` |
| `GET /atlas/summary?<filters>` | Summary |
| `GET /atlas/features?<filters>&bbox=west,south,east,north&zoom=9` | GeoJSON FeatureCollection |
| `GET /atlas/records?<filters>&kind=road&page=1&pageSize=25` | `{ "total", "rows" }` |
| `GET /atlas/export?<filters>&kind=road&format=csv` | CSV file, with header `X-Total-Count` |
| `GET /villages/search?q=text` | `{ "items": [Village match] }` |
| `GET /villages/:stableId` | Village |
| `GET /habitation-proposals?page=1&pageSize=25` | `{ "total", "rows": [Proposal] }` |
| `GET /habitation-proposals/duplicates?name&mandal&gp&latitude&longitude` | `{ "items": [Duplicate] }` |
| `POST /habitation-proposals` | Proposal, code 201 |
| `GET /habitation-proposals/:proposalId` | Proposal |
| `POST /habitation-proposals/:proposalId/decision` | Any JSON object |

`kind` is `habitation`, `road` or `structure`.

### Option

    { "value": string, "label": string or null, "mandal": string (gp only) }

- `[]` means no data was supplied. The screen then says "Not recorded".
- If only some records lack a value, add `{ "value": "_none", "label": null }`.
- Use IDs as `value` for mandal and GP, since GP names can repeat. A GP's `mandal` is the mandal's `value`.

### Summary

    {
      "counts": {
        "habitation": { "total": integer, "mapped": integer },
        "road":       { "total": integer, "mapped": integer },
        "structure":  { "total": integer, "mapped": integer }
      },
      "bounds": [west, south, east, north] or null,
      "costRupees": number or null,
      "costMissing": integer
    }

- `mapped` counts records with a geometry. With no filters, roads should be 2,435 total and 2,434 mapped.
- `bounds` is the full extent of the mapped records (`ST_Extent`). The map opens there.
- `costRupees` is in whole rupees. Convert first if the Excel uses lakhs. Sum each work once: do not
  join to villages before `SUM`. `costMissing` counts works with no cost.

### Features

- Return every matching record whose geometry meets the box. Never cut the list short without an error.
- One feature per `stableId`. Points for habitations and structures, lines for roads.
- Properties: `stableId`, `recordKind`, `name`; also `accessStatus`, `doliStatus` for habitations;
  `type`, `status`, `villages` for works. Keep to these so the reply stays small.
- Use a GiST index on the geometry. Simplify road lines at low `zoom` with
  `ST_SimplifyPreserveTopology`, but never drop a road. Turn on gzip.

### Records

- Habitation: `stableId`, `recordKind`, `name`, `gp`, `mandal`, `accessStatus`, `doliStatus`,
  `noLinkedWork`, `noRoadWork`, `isMapped` (last three are booleans).
- Road and structure: `stableId`, `recordKind`, `name`, `type`, `villages` (list), `mandal`, `status`,
  `department`, `grant`, `year`, `contractor`, `officer`, `isMapped`.

### Export

- Hold every matching row, not one page. `X-Total-Count` is the number of records in the file.
- The page refuses to save a file whose count differs from the list.
- Start text cells that begin with `=`, `+`, `-` or `@` with an apostrophe, so Excel does not run them.
- If the web app is on another domain, also send `Access-Control-Expose-Headers: X-Total-Count`.

### Village match and Village

A match has `stableId`, `name`, `gp`, `mandal`. Return about 10, best first. Accept spelling
differences (`pg_trgm` is suitable) and add an index, so replies come in well under a second.

A village has the habitation record fields, plus:

    {
      "location": { "latitude": number, "longitude": number } or null,
      "households": integer or null,
      "costRupees": number or null, "costMissing": integer,
      "roads": [Work], "structures": [Work], "works": [Work]
    }

`works` holds linked works that are neither a road nor a structure record, or `[]`.
A Work has `stableId`, `recordKind`, `name`, `type`, `villages`, `status`, `department`,
`costRupees` and `servedVillages: [{ "stableId", "name" }]`. A shared road appears under every
village it serves, with its full cost.

### Proposals

A Duplicate has `stableId`, `name`, `gp`, `mandal`, `distanceMetres`, and `isProposal: true` if it is
another pending proposal. Search by similar name and by distance.

`POST /habitation-proposals` body: `requestId` (32 hex digits, valid as a PostgreSQL `uuid`), `name`,
`mandal`, `gp` (option values), `latitude`, `longitude`, `accuracyMetres`, `households`, `note`,
`duplicatesSeen` (list of IDs).

- Make `requestId` unique. If it arrives again, return the first proposal; do not add another.
- Send 400 for invalid details.

A Proposal has `proposalId` (string), `status` (`pending`, `approved` or `rejected`), `name`, `gp`,
`mandal` (names), `latitude`, `longitude`, `households`, `note`, `submittedBy`, `submittedAt`,
`decidedBy`, `decidedAt`, `decisionReason`, `stableId` (set once approved), `canDecide` (boolean).
Dates are ISO 8601 with a time zone.

Decision body: `{ "decision": "approved" or "rejected", "reason": string }`.
- Check on the server that the user is an officer for this area. Return 409 if already decided.
- A pending or rejected proposal must not appear in any atlas count, list, map or export.
- Until logins exist (Phase 3), refuse both POSTs with 401 and send `canDecide: false`.
