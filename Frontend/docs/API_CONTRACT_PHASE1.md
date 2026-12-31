# API contract, Phase 1

**Status: proposed by the frontend. The backend team has not agreed it yet.**
Field names below are API names, not Excel headers. The import maps the Excel columns to them.

## Rules for every endpoint

- Base path: `/api/v1`. Replies are JSON.
- A missing value is `null`. Never send `0`, `"-"` or `"N/A"` in its place.
- `stableId` is a string, unique across roads, structures and habitations.
- Leave test entries out of all counts and rows. If one must be sent, mark it `"isTest": true`.
- A count and the `total` of its rows must come from the same query condition.
- Keep a fixed sort order (for example by `stableId`), so rows do not repeat across pages.
- The server checks role and area on every call.

| Code | Use it when |
|---|---|
| 401 | Not signed in |
| 403 | Role or area not allowed |
| 404 | Unknown address or record |
| 409 | The record changed since it was loaded |
| 500 | Server fault. Send no stack trace or SQL |

## Endpoints

| Method and path | Reply |
|---|---|
| `GET /reconciliation` | Summary |
| `GET /reconciliation/:key/rows?page=1&pageSize=25` | Page of rows |
| `GET /data-quality` | Summary |
| `GET /data-quality/:key/rows?page=1&pageSize=25` | Page of rows |
| `POST /works/:stableId/village-match` | Any JSON object, code 200 or 201 |

`page` starts at 1. `pageSize` is 25, 50 or 100; the server must enforce a maximum of 100.

### Summary

    { "items": [ { "key": string, "count": integer or null, "explanation": string or null } ] }

`count: null` means "not counted". `explanation` is used only by reconciliation: the reason for a
difference from the Excel, written by the data team.

### Page of rows

    { "total": integer, "rows": [ ... ] }

`total` counts all matching rows, not only this page.

## Keys

- Reconciliation: `habitations`, `suspected-no-road`, `roads`, `structures`, `works-in-progress`,
  `halted-or-stopped`, `not-grounded`
- Data quality: `repeated-structure-ids`, `repeated-road-ids`, `identical-road-lines`,
  `unnamed-roads`, `unmatched-works`, `field-notes`, `unmapped-roads`

## Row fields

Every row: `stableId`, `name`, `mandal`, `recordKind` (`"habitation"`, `"road"` or `"structure"`),
and optional `isTest`. All fields are strings or `null` unless shown otherwise.

| Rows for | Extra fields |
|---|---|
| `habitations`, `suspected-no-road` | `gp`, `accessStatus` |
| All other reconciliation keys | `type`, `villages` (list of strings), `status` |
| `repeated-structure-ids`, `repeated-road-ids` | `originalId`, `type`, `villages` |
| `identical-road-lines` | `lineGroupId` (same value for identical lines), `type`, `villages` |
| `unnamed-roads`, `unmapped-roads` | `type`, `villages` |
| `field-notes` | `originalNote` (exact text), `fieldName`, `extractedValue`; add `type` and `villages` for roads. Send only unchecked values |
| `unmatched-works` | `type`, `villages`, `department`, `recordedVillage` (as written in the source), `canConfirm` (boolean), `suggestion` |

`suggestion` is `null` or:

    { "habitationId": string, "name": string, "gp": string, "mandal": string, "distanceMetres": number }

Calculate the distance in PostGIS from the real geometry. If a work has no geometry, send `suggestion: null`.

## Confirming a village

`POST /works/:stableId/village-match` with body `{ "habitationId": string }`.

- Check on the server that the user is an officer for this area. `canConfirm` only shows the button.
- Until logins exist (Phase 3), send `canConfirm: false` and refuse the POST with 401.
- Save who confirmed, when, and the old and new values as a new history row.
- Return 409 if the work already has a confirmed village.
- Never apply a suggestion automatically.

## Definitions to agree

1. Repeated IDs (927 and 521): every row sharing an ID, or only the extra copies?
2. Identical lines (108): road records, or groups?
3. Unmapped roads: only roads with no line, or something wider?
4. Works matching no village (174): do these include both roads and structures?
5. Suspected no road (457): an Excel column, or a rule? If a rule, which one?
6. Exact status spellings behind in progress, halted or stopped, and not grounded.
