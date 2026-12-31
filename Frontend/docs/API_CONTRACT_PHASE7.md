# API contract, Phase 7 (dashboard)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in the earlier contracts still apply, including the role and area check on every call.

| Method and path | Reply |
|---|---|
| `GET /dashboard/queues?<filters>` | Summary |
| `GET /dashboard/queues/:key/rows?<filters>&page=1&pageSize=25` | `{ "asOf", "total", "rows": [Row] }` |
| `GET /dashboard/queues/:key/export?<filters>&format=csv` | CSV with header `X-Total-Count`, as in Phase 2 |

`<filters>` are the Phase 2 filters. Village filters narrow works in the same way as in the atlas.
Officers and reviewers may call these. A reviewer gets only their own areas.

## Making the numbers equal

**Write one SQL function per queue that takes the filters and the user's areas.** The number is
`count(*)` over it, the list is one page of it, and the export is all of it. Then they cannot differ.

- One number counts one row of the list. A work with two unpaid bills is two rows in `unpaid-bills`.
- Do not join to villages in a way that repeats a work. A shared road is one row.
- Leave out test entries (`isTest`) in all three.
- Sort by a fixed order that ends with a unique ID, or rows can repeat or vanish between pages.

## Summary

    {
      "asOf": time,
      "items": [ { "key", "count": integer or null, "rule": string or null, "someNotChecked": boolean } ]
    }

- `asOf` is the server's time when it counted. The page uses it to work out ages.
- `count: null` means not counted. Send `0` only if the queue was checked and is empty.
- `rule` is the rule in plain words, such as "Target date has passed and the work is not complete".
  The page shows it above the list, so keep it next to the SQL.
- `someNotChecked: true` if some records lack the data to decide, for example works with no target date.
  The page then says the number is not complete.

## Which records are in each queue

**These are suggestions. ITDA must agree each one before the SQL is written.** Use Indian time.

| `key` | One row is | Suggested rule |
|---|---|---|
| `missing-reports` | a work | `reportState` is `overdue` (Phase 3) |
| `delayed` | a work | Target date, or the latest approved extension, has passed and progress is below 100% |
| `stalled` | a work | Started, below 100%, and accepted progress has not risen for **N days (to be decided)** |
| `unpaid-bills` | a bill | Certified and `pendingRupees` is above 0. If payments are not recorded, leave it out and set `someNotChecked` |
| `returned-reports` | a report | Returned, and no newer report has answered it |
| `awaiting-handover` | a work | 100% complete, without both a transfer date and a document number (Phase 4 rule) |

One work may be in several queues, so the six numbers must not be added together.

## Row

    {
      "itemId": string (unique in the queue),
      "work": { "stableId", "recordKind", "name", "type", "villages", "mandal" },
      "responsible": { "name", "phone" } or null,
      "nextAction": string or null,
      "dueDate": "YYYY-MM-DD" or null,
      "isOverdue": boolean,
      "latestEvidenceAt": time or null,
      "billNumber": string or null, "pendingRupees": number or null   (unpaid-bills only)
    }

- `responsible` is the person who must act next, for example the engineer for a missing report. Send
  `null` if nobody is recorded. Do not guess.
- `latestEvidenceAt` is the real capture time of the newest photo of the work that was not rejected.
- `pendingRupees` must be a JSON number (Phase 4).

## Export

One line per row, holding at least the fields above. The page refuses to save a file whose
`X-Total-Count` differs from the list. `npm run check:dashboard` also counts the lines in the file.

## Live updates

The page sends `watch` with `{ "kind": "dashboard", "id": "all" }`. Send `changed` with the same two values
after a change that can move a record into or out of a queue. Put areas in the room name, as for
`reviews`. Some queues change with the date alone, so also send it just after midnight, Indian time.
