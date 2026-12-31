# ASR ATLAS web app

Phase 1: app shell, reconciliation and data quality. Phase 2: atlas, village pages and proposals.
Phase 3: sign-in, roles, assigned works and staff assignments. Phase 4: the work file.
Phase 5: report review for AE/AEE. The Android app is in [../Mobile](../Mobile/README.md).
Phase 6: photo checks, AI results, engineer decisions and live updates. Phase 7: dashboard and deployment.
React, MapLibre GL, React Router and Vite, in plain JavaScript.

## Run

Needs Node.js 24.15 or newer (tested on 24.21). In PowerShell:

    cd Frontend
    npm install
    Copy-Item .env.example .env
    npm run dev

Open the address it prints. Set `API_PROXY_TARGET` in `.env` to the Express server's address.
With no server running, pages show "Cannot reach the server". That is correct: the app holds no sample data.

    npm test         # automated tests
    npm run build    # production files in dist/

To put it online, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md). For the field-test log, the automatic checks and
the known limits, see [docs/FIELD_TEST.md](docs/FIELD_TEST.md).

## Base map

Set `VITE_BASEMAP_TILES` and `VITE_BASEMAP_ATTRIBUTION` in `.env` once the district approves a
source, then restart. Until then records are drawn on a plain background and the page says so.
Both values are visible in the browser. If the source needs a secret key, send tiles through Express.

## Folders

| Folder | Holds |
|---|---|
| `src/api` | The one API client, error wording, reply checks and loading hook |
| `src/auth` | Sign-in, session checks and the role guard |
| `src/components` | Layout, table, badge, "Not recorded", loading, empty and error states |
| `src/config` | The shared filter object, access values, Excel reference figures and table columns |
| `src/compare` | Photo comparison, AI panel, decision form, and all their wording in `words.js` |
| `src/live` | The Socket.IO connection |
| `src/pages` | One file per screen |
| `src/work` | The sections of the work file, and `rules.js` for handover, repair and pending checks |
| `src/test` | Tests, with made-up samples the app never loads |
| `docs` | API contracts: [Phase 1](docs/API_CONTRACT_PHASE1.md), [Phase 2](docs/API_CONTRACT_PHASE2.md), [Phase 3](docs/API_CONTRACT_PHASE3.md), [Phase 4](docs/API_CONTRACT_PHASE4.md), [Phase 5](docs/API_CONTRACT_PHASE5.md), [Phase 6](docs/API_CONTRACT_PHASE6.md), [Phase 7](docs/API_CONTRACT_PHASE7.md) |
| `checks` | Scripts that open the real website and check it |

## Manual checklist, Phase 1

Without the server:
- [ ] Both pages show "Cannot reach the server" and no figures.

With the real API:
- [ ] Every imported total opens its records, and the list total is the same number.
- [ ] Every data-quality tab shows its count and rows.
- [ ] Each difference shows its explanation, or "Not recorded".
- [ ] An unnamed road shows its type, village and ID.
- [ ] Next, Previous and rows per page work. Refreshing keeps the same page.
- [ ] Field notes show the original note and "Needs checking".
- [ ] An unmatched work changes only after an officer clicks Confirm, then "Yes, link it".
- [ ] A direct POST by a non-officer is refused by the server.
- [ ] Pages work on a phone-width screen and with the keyboard only.

## Manual checklist, Phase 2

Acceptance: fill this in for five different filter combinations. With the whole area in view, every
number in a row must agree. Records without a location are named under the map.

| Filters (copy the URL) | Kind | Count | List total | On map + without location | Export rows |
|---|---|---|---|---|---|
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |
| | | | | | |

- [ ] Time a search for one village in each of the 11 mandals. Each opens in under 10 seconds.
- [ ] Refresh, Back and a copied link all keep the filters.
- [ ] A filter with no supplied data says "Not recorded".
- [ ] "No linked work" and "No road work" give different lists.
- [ ] Doli status appears separately from road access.
- [ ] A shared road appears under each village it serves, and the total cost counts it once.
- [ ] With the approved source set, the base map loads and shows its credit line.
- [ ] A proposal shows possible duplicates before it can be sent, then shows as pending.
- [ ] A pending proposal is not in any count, map, list or export.
- [ ] A direct decision POST by a non-officer is refused by the server.
- [ ] "Use my location" works on a phone. Browsers allow it only over HTTPS or on localhost.

## Manual checklist, Phase 3

Acceptance needs two engineers in different areas, and the ID of a work in engineer A's area only.

- [ ] Sign in as engineer B and type `/works/WORK_ID` in the address bar. "Access refused" appears,
      with nothing about the work.
- [ ] The API refuses the direct call too. Run this in PowerShell and sign in as engineer B.
      It must print 403:

```powershell
$api = 'http://localhost:4000/api/v1'
$work = 'WORK_ID'
$login = Get-Credential
$body = @{ username = $login.UserName; password = $login.GetNetworkCredential().Password } | ConvertTo-Json
Invoke-RestMethod "$api/session" -Method Post -Body $body -ContentType 'application/json' -Headers @{ 'X-ASR-Atlas' = '1' } -SessionVariable engineer | Out-Null
try { (Invoke-WebRequest "$api/works/$work" -WebSession $engineer -UseBasicParsing).StatusCode } catch { [int]$_.Exception.Response.StatusCode }
```

- [ ] Repeat with a work of engineer B's own. It must print 200.
- [ ] Engineer B's atlas, search, counts and export hold no records from engineer A's area.
- [ ] Engineer B is refused at `/staff`, `/reconciliation` and `/data-quality`.
- [ ] Sign out, then press Back. The sign-in form appears with no earlier data.
- [ ] With the session expired on the server, the next click asks for sign-in and then opens the same page.
- [ ] Sign in as someone else in a second tab, then return to the first. It changes to the new user.
- [ ] Adding and ending an assignment each add one dated history row. Older rows do not change.
- [ ] "My works" shows status, next due date and report state, or "Not recorded".

## Manual checklist, Phase 4

- [ ] Acceptance: open a real work with no contractor, agreement or payment data. Every such field says
      "Not recorded". There is no ₹0, no 0% and no made-up date.
- [ ] Choose three works with bills and compare every amount with the source, including the pending one.
- [ ] The pending amount is not changed by uncertified claims.
- [ ] The original target date is unchanged on a work with an approved extension.
- [ ] Tap-to-call opens the dialler on a phone with the right number.
- [ ] Leave the page open until the photo links end, then open a large photo. "Get a new link" works.
- [ ] A 100% work with no transfer document says "Handover pending".
- [ ] A handed-over work with an unpaid bill still shows the bill and the pending amount.
- [ ] A repair with no verifying officer says "Repair reported, not verified".
- [ ] After a change on the server, the history has one more row and the older rows are the same.

## Manual checklist, Phase 5 (web review)

- [ ] A reviewer sees only waiting reports from their own areas.
- [ ] Flags appear for far, fake or missing GPS, and for test entries.
- [ ] Returning needs a reason and a deadline. Both appear on the engineer's phone after a sync.
- [ ] The API refuses a decision sent by an engineer (403) and a second decision (409).

## Manual checklist, Phase 6

**Use only real photos with their real capture times. Never stage or backdate one.** If a case has not
happened yet, write "not yet seen" here.

| Case | Work and viewpoint | Both dates | Seen on |
|---|---|---|---|
| Two photos about two weeks apart | | | |
| Baseline | | | |
| Cannot compare | | | |
| AI failure | | | |

- [ ] The gap in days matches the two dates.
- [ ] Side by side and slider show the same two photos, with the earlier one on the left.
- [ ] A similar photo from a different week is sent to the reviewer, not rejected.
- [ ] Possible damage shows an inspection request, and the reported progress stays the same.
- [ ] The engineer decision and the AI result are both still visible afterwards.
- [ ] With the page open, a finished AI check appears without reloading, and typed text stays.
- [ ] Stop the server: the page says "Live updates off". Start it again: it recovers by itself.
- [ ] A user from another area gets 403 for the comparison and no live messages about it.

A real AI failure can be seen safely on a test server by switching off its internet connection.

## Manual checklist, Phase 7

- [ ] Acceptance: `npm run check:dashboard` against the real server ends with "Not OK: 0".
- [ ] `npm run check:pages` against the real server ends with "Problems: 0".
- [ ] For each queue, ITDA has agreed the rule shown above the list.
- [ ] For each queue, pick one record and confirm from its work file that it belongs there.
- [ ] Open an exported file in Excel. Its rows match the first page of the list.
- [ ] With the dashboard open, accept or return a report elsewhere. The numbers change without reloading.
- [ ] A reviewer sees numbers for their own areas only. An engineer is refused.
- [ ] A test entry changes no number.
- [ ] On a phone, each record is a readable card and "Call" opens the dialler.
