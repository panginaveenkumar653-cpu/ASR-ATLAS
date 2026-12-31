# API contract, Phase 6 (photo checks, AI review and live updates)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in the earlier contracts still apply. The server runs every photo check and AI call. AI keys
stay on the server.

## Endpoints

| Method and path | Who | Reply |
|---|---|---|
| `GET /comparisons/:comparisonId` | role and area | Comparison |
| `POST /comparisons/:comparisonId/decision` | server decides, see `canDecide` | Any JSON object |

Create one comparison for every accepted upload, including a baseline. Add `comparisonId` to
`GET /reviews/:reportId` (Phase 5). In `/works/:id/ai-results` (Phase 4), `state` may also be `baseline`.

### Comparison

    {
      "comparisonId": string, "viewpointName": string, "isTest": boolean,
      "state": "baseline" | "pending" | "retrying" | "failed" | "done",
      "laterPhoto":   { "photoId", "viewpointId", "takenAt", "url" },
      "earlierPhoto": { "photoId", "viewpointId", "takenAt", "url" } or null,
      "checks": [ { "code": string, "sameVisit": boolean (near_duplicate only) } ],
      "ai": AI result or null,
      "failure": { "code", "lastTriedAt", "nextTryAt" } or null,
      "inspection": { "requestedAt" } or null,
      "humanDecision": { "decision", "note", "decidedBy", "decidedAt" } or null,
      "canDecide": boolean
    }

- Both photos must have the same `viewpointId`. The page refuses to compare different ones.
- `takenAt` is the real capture time. **Never change it.** The page works out the gap in days from it.
- `earlierPhoto` is the newest earlier photo from that viewpoint that was not returned or rejected.

### Photo checks

| `code` | What the server does |
|---|---|
| `identical_photo` | Same SHA-256 as an earlier photo. Reject: mark the report returned |
| `near_duplicate`, `sameVisit: true` | Mark returned and ask for another side |
| `near_duplicate`, `sameVisit: false` | **Never reject.** Send to the reviewer |
| `wrong_viewpoint`, `blurry`, `too_dark` | Mark returned, or send to the reviewer if unsure |
| `gps_flag`, `compass_flag` | Never reject. Send to the reviewer |

- Same visit: agree a rule, for example the same calendar day in India. Different week means not rejected.
- **Always store the upload and send the phone its normal Phase 5 receipt**, even for a rejected photo.
  Then return the report. If the server refused the upload instead, it would stay stuck on the phone.
- The engineer sees a returned photo on the phone through `returnedReports`. Write the `reason` in plain
  words, such as "Almost the same photo. Take one from another side.", and set a `deadline`.
- **The phone does not send a compass direction yet.** Send `compass_flag` only if you have real data.

### AI result

    {
      "result": "visible_progress" | "no_visible_change" | "possible_damage" | "cannot_compare",
      "component", "visible_evidence" (text or list), "region", "not_visible" (text or list),
      "uncertainty", "reason", "quantity_mismatch" (true, false or null),
      "model", "version", "time"
    }

- Check the AI's JSON on the server. If a field is wrong, treat it as a failure with `invalid_reply`.
- `uncertainty` is `low`, `medium` or `high`, not a number.
- No percentages anywhere. Ask for this in the AI prompt and reject replies that have one. The page hides
  any that get through.
- `cannot_compare` is a normal result, not a failure.
- Save the full reply with model, version and time. A new run is a new row.

### Failures

`failure.code`: `timeout`, `service_unavailable`, `limit_reached`, `photo_unreadable`, `invalid_reply`.
Use `retrying` with `nextTryAt` while more tries are planned, then `failed`. Never send raw error text.
A failed AI check must not block the report, the review or the sync.

### Decision

Body: `{ "decision", "note", "aiResultSeen": AI result code or null }`. `decision` is `progress_seen`,
`no_change_seen`, `inspection_requested`, `no_damage_seen` or `cannot_compare`. `note` is required.

- Save it in its own table beside the AI result. Never change the AI row. Add a history entry.
- 409 if a decision exists, or if `aiResultSeen` is not the current result.
- `possible_damage` from the AI opens an inspection request by itself. `inspection_requested` from a
  person opens one too, if none is open. **Neither may change progress, status or payment.**

## Live updates with Socket.IO

- Path `/socket.io`, on the same address as the website. Check the session cookie when it connects.
- The page sends `watch` and `unwatch` with `{ "kind", "id" }`:

| `kind` | `id` | Send `changed` when |
|---|---|---|
| `comparison` | comparison ID | Its state, checks, AI result or decision changes |
| `work` | work `stableId` | One of its AI results or decisions changes |
| `reviews` | `all` | The waiting list in the user's areas changes |

- On `watch`, check role and area, then join a room. Put areas in the `reviews` room name.
- Send only `changed` with `{ "kind", "id" }`. **Never send record data through the socket.** The page
  asks the API again, so permission checks always apply.
- Send it after the database transaction has finished.
- Disconnect a user's sockets when they sign out, their session ends, or their areas change.
