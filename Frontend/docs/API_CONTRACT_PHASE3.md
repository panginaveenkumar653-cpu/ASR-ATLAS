# API contract, Phase 3 (logins, roles and assignments)

**Status: proposed by the frontend. The backend team has not agreed it yet.**
The rules in [Phase 1](API_CONTRACT_PHASE1.md) and [Phase 2](API_CONTRACT_PHASE2.md) still apply.

## Security rules the server must enforce

The frontend hides links and pages, but that is only for convenience. The server is the protection.

1. **Every endpoint from all phases** needs a valid session, except `POST /session`. No session: 401.
2. **Check role and area on every call**, using the session only. Never trust a user ID, role or area
   sent by the browser.
3. **403 for a record outside the user's area**, with an empty body. Do not include the record's name.
4. Apply areas inside the SQL for lists, counts, search, map, filter options and export. A user who
   may open a page gets only their own area's rows, not a 403.
5. An engineer may open a work if it is assigned to them **or** is in one of their areas.
   A shared road counts if any village it serves is in the area. *Please agree this rule.*
6. Read the role and areas from the database on each request, so a change works at once.
7. Session: random ID in a cookie with `HttpOnly`, `SameSite=Lax`, `Path=/`, and `Secure` in
   production. Give it a new ID at sign-in, an expiry time, and delete it on the server at sign-out.
8. Reject every POST and DELETE without the header `X-ASR-Atlas: 1` (403). Other websites cannot
   send it, provided CORS does not allow them.
9. Store passwords with argon2id or bcrypt. Limit failed sign-ins (429). Give the same 401 for an
   unknown username and a wrong password. Never log passwords.
10. Send `Cache-Control: no-store` on every API reply.

## Roles used by the screens

| Page | officer | engineer | reviewer | field_staff |
|---|---|---|---|---|
| Atlas, village and work pages | yes | yes | yes | yes |
| My works | | yes | | |
| Proposals | yes | | | yes |
| Staff and assignments | yes | | | |
| Reconciliation, data quality | yes | | | |

*Please agree this table.* It is in `src/config/roles.js`.

## Endpoints

| Method and path | Who | Reply |
|---|---|---|
| `GET /session` | anyone | User, or 401 |
| `POST /session` | anyone | User and the cookie; 401 or 429 |
| `DELETE /session` | signed in | 204 |
| `GET /my/works?page&pageSize` | engineer | `{ "total", "rows": [My work] }` |
| `GET /works/:stableId` | role and area | Work |
| `GET /works/search?q=text` | officer | `{ "items": [{ "stableId", "recordKind", "name", "type", "villages" }] }` |
| `GET /staff?page&pageSize` | officer | `{ "total", "rows": [Staff row] }` |
| `GET /staff/:userId` | officer | Staff member |
| `GET /staff/:userId/history?page&pageSize` | officer | `{ "total", "rows": [History row] }`, newest first |
| `POST /staff/:userId/assignments` | officer | Any JSON object, 201 |
| `POST /assignments/:assignmentId/end` | officer | Any JSON object |

### User

    {
      "userId": string, "name": string,
      "role": "officer" | "engineer" | "reviewer" | "field_staff",
      "allAreas": boolean,
      "areas": [ { "mandal": string, "gp": string or null } ]
    }

`mandal` and `gp` are names. `gp: null` means the whole mandal. `allAreas: true` means the whole
district. Sign-in body: `{ "username": string, "password": string }`.

### My work and Work

Both have `stableId`, `recordKind`, `name`, `type`, `villages`, `mandal`, `status`, and:

- `nextDueDate`: `"YYYY-MM-DD"` or `null`.
- `reportState`: `due`, `overdue`, `submitted`, `returned`, `accepted` or `null`. The server decides
  using its own clock in Indian time.

A Work also has `officers: [{ "userId", "name", "role", "assignedAt" }]`, current assignments only.
Phase 4 will add more fields.

### Staff

- Staff row: `userId`, `name`, `role`, `allAreas`, `areas`, `workCount` (current works).
- Staff member: `userId`, `name`, `role`, `areaAssignments: [Assignment]`, `workAssignments: [Assignment]`,
  current ones only. `workCount` must equal the length of `workAssignments`.
- Assignment: `assignmentId`, `kind`, `area` or `work`, `assignedAt`, `assignedBy` (name).
- History row: `historyId`, `happenedAt`, `action` (`assigned` or `ended`), `kind`, `area` or `work`,
  `changedBy` (name), `reason`.

`kind` is `area` (with `area: { "mandal", "gp" }`) or `work` (with
`work: { "stableId", "recordKind", "name", "type", "villages" }`).

### Changing assignments

Add: `{ "requestId", "kind": "work", "stableId", "reason" }` or
`{ "requestId", "kind": "area", "mandal", "gp" or null, "reason" }`. Here `mandal` and `gp` are filter
option values. End: `{ "reason": string }`.

- Save the change and its history row in one transaction. The server sets the date and the officer.
- The history table only takes `INSERT`. Remove `UPDATE` and `DELETE` rights from the app's database user.
- Ending sets an end date on the assignment. It never deletes a row.
- Make `requestId` unique. If it arrives again, return the first result.
- 400 for a missing reason. 409 if the assignment already exists or has already ended.
