# API contract, Phase 4 (Work file)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in [Phase 1](API_CONTRACT_PHASE1.md), [Phase 2](API_CONTRACT_PHASE2.md) and
[Phase 3](API_CONTRACT_PHASE3.md) still apply, including the role and area check on every call.

## Rules for this page

1. **Missing is `null`, never `0`.** Send `0` only if the source says zero. If no payment data was
   supplied, `paidRupees` and `pendingRupees` are `null`. Avoid `COALESCE(..., 0)` here: a `SUM` over
   no rows is `NULL`, and that is what we want.
2. **Send money and percentages as JSON numbers.** The `pg` library returns `NUMERIC` as text such
   as `"1200.00"`; convert it. The page refuses text and shows an error, so that money is never hidden.
3. Amounts are in rupees. Dates are `"YYYY-MM-DD"`. Times are ISO 8601 with a time zone.
4. The server decides `isOverdue`, using Indian time.
5. A person who may open the work may read every section. If money or phone numbers should be hidden
   from a role, send `null` or tell us; a 403 for one section replaces the whole page.
6. Test entries carry `isTest: true` if they are sent at all.

## Endpoints

All are `GET` and read-only.

| Path | Reply |
|---|---|
| `/works/:stableId` | Work |
| `/works/:stableId/bills` | Billing |
| `/works/:stableId/bottlenecks` | `{ "items": [Bottleneck] }` |
| `/works/:stableId/damage` | `{ "items": [Damage] }` |
| `/works/:stableId/photos?page&pageSize` | `{ "total", "rows": [Photo] }`, newest first |
| `/works/:stableId/reports?page&pageSize` | `{ "total", "rows": [Report] }`, newest first |
| `/works/:stableId/ai-results?page&pageSize` | `{ "total", "rows": [AI result] }`, newest first |
| `/works/:stableId/history?page&pageSize` | `{ "total", "rows": [History entry] }`, newest first |

### Work

The Phase 3 fields, plus:

| Field | Shape |
|---|---|
| `originalId`, `gp`, `department`, `grant` | string or `null` |
| `location` | `{ "latitude", "longitude" }` or `null`. For a road use `ST_PointOnSurface` |
| `progressPercent`, `progressAsOf` | number and date, from the engineer's latest accepted report |
| `sanction`, `agreement` | `{ "number", "date", "amountRupees" }` or `null` |
| `contractor` | `{ "name", "phone" }` or `null` |
| `originalTargetDate` | date. Never overwrite it when an extension is approved |
| `extensions` | list of `{ "extensionId", "extendedTo", "approvedOn", "approvedBy", "orderNumber" }`, approved ones only |
| `handover` | `{ "transferredOn", "documentNumber", "handedOverBy", "receivedBy", "file" }` or `null` |

Each entry in `officers` also has `phone` and `designation`.

**Handover rule, the same for the Phase 7 queue:** handed over means both `transferredOn` and
`documentNumber` exist. Otherwise, a work at 100% is "Handover pending".

### Billing

    {
      "totals": { "netPassedRupees", "paidRupees", "pendingRupees" },
      "bills": [ {
        "billId", "billNumber", "billDate", "grossRupees",
        "netPassedRupees", "paidRupees", "pendingRupees",
        "deskName", "deskSince",
        "payments": [ { "paymentId", "paidOn", "amountRupees", "reference" } ]
      } ],
      "claims": [ { "claimId", "claimNumber", "claimedOn", "amountRupees", "deskName" } ]
    }

- `pendingRupees` = net amount passed minus payments **against that same bill**. The page shows your
  figure and warns if it does not equal net minus paid.
- `totals` covers certified bills only. `claims` holds uncertified claims, never included in `totals`.
- Keep sending bills after handover.

### Bottleneck and Damage

- Bottleneck: `bottleneckId`, `description`, `raisedOn`, `actionOwner` (`{ "name", "phone" }`),
  `nextAction`, `dueDate`, `isOverdue`, `closedOn`, `closureProof` (`{ "description", "file" }` or `null`).
- Damage: `damageId`, `reportedAt`, `description`, `stretch` (text, such as a km range), `passability`
  (`passable`, `passable_with_difficulty`, `not_passable`), `owner` (`{ "name", "phone" }`), `deadline`,
  `isOverdue`, `repair` (`{ "repairedOn", "verifiedBy", "verifiedAt", "file" }` or `null`).
  A repair counts as verified only with both `verifiedBy` and `verifiedAt`.

### Photo, Report, AI result, History entry

- Photo: `photoId`, `viewpointName`, `takenAt`, `takenBy`, `isBaseline`, `thumbnailUrl`, `url`.
- Report: `reportId`, `weekEnding`, `reviewState` (Phase 3 `reportState` values), `reviewReason`, `stage`,
  `progressPercent`, `expenditureRupees`, `workDone`, `noChangeReason`, `nextAction`, `submittedBy`,
  `submittedAt`.
- AI result: `comparisonId`, `viewpointName`, `earlierTakenAt`, `laterTakenAt`, `state` (`pending`,
  `retrying`, `failed`, `done`), `result` (`visible_progress`, `no_visible_change`, `possible_damage`,
  `cannot_compare`), `reason`, `humanDecision` (`{ "decision", "note", "decidedBy", "decidedAt" }` or
  `null`). Phase 6 adds the rest.
- History entry: `historyId`, `happenedAt`, `title`, `details`, `changedBy`. Insert only, as in Phase 3.

### Files and photo links

A `file` is `{ "url": string }`. Create every photo and file link when the request arrives, valid for
about 10 minutes, and only after the role and area check. Keep the storage private and do not log the
links. When a photo link has ended, the page asks for the list again to get new ones.
