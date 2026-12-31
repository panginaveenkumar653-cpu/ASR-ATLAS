# Field test

Record only what really happened. **Never stage or backdate a photo.** If something was not tried, write
"not tried". Keep filled-in copies out of Git, because they may hold names and places.

## Log

| | |
|---|---|
| Date and place | |
| Testers | |
| Website address and commit | |
| App version, and TEST or real build | |
| Phone 1: model, Android version | |
| Phone 2: model, Android version | |

| No. | Time | Phone or laptop | Signal (none, weak, good) | Work ID and viewpoint | What we did | What we expected | What happened | Report number | OK or problem |
|---|---|---|---|---|---|---|---|---|---|
| 1 | | | | | | | | | |
| 2 | | | | | | | | | |
| 3 | | | | | | | | | |

| Problem no. | How serious (stops work, slows work, small) | Steps to see it again | Who will fix it | Fixed and tested again on |
|---|---|---|---|---|
| | | | | |

GPS check: stand at a known point and compare.

| Work ID | GPS accuracy shown (m) | Distance shown (m) | Real distance (m) | Open sky, trees or valley |
|---|---|---|---|---|
| | | | | |

## Automatic checks

They open the real website in Microsoft Edge and only read; they change nothing. Use a **district officer**
account, because it sees all 11 mandals. In PowerShell, in the `Frontend` folder:

```powershell
$login = Get-Credential
$env:ATLAS_URL = 'https://YOUR-SERVER'
$env:ATLAS_USER = $login.UserName
$env:ATLAS_PASSWORD = $login.GetNetworkCredential().Password
npm run check:pages
npm run check:dashboard
Remove-Item Env:ATLAS_PASSWORD
```

| Command | What it does | Passes when |
|---|---|---|
| `npm run check:pages` | Opens 2 random villages and 2 random works in each of the 11 mandals: 22 of each | Every page shows the right name and ID, with no error or broken value |
| `npm run check:dashboard` | Compares each queue's number, list total and rows in the exported file, for the district and each mandal | All three are equal, every time |

Results are saved in `checks/results/`, which Git ignores. Run them when nobody is changing records: a change
between two steps can look like a difference. Then run that check again.

A random check cannot prove that every page is right. By hand, also compare five villages and five works with
the source Excel.

| Date | Address | `check:pages` | `check:dashboard` | By |
|---|---|---|---|---|
| | | | | |

## Known limits of the frontend

**Website**
- It needs a connection. Only the phone app works offline.
- Without an approved base map, records are drawn on a plain background.
- The export is CSV. It has no charts or PDF.
- If a record changes between the count and the list, the page may warn that they differ until it refreshes.
- Exports and AI results are only as good as the source records. Missing values stay "Not recorded".
- The AI only advises. It can be wrong, and an engineer must decide.
- Labels are in English. There is no Telugu version yet.
- Checked in Microsoft Edge only. Other browsers have not been tried.

**Phone app**
- Android only. Reports are sent only while the app is open.
- Answers typed but not saved are lost if Android closes the app.
- Uninstalling it or clearing its data deletes reports that were not sent.
- It does not record a compass direction, so the direction check has no data yet.
- A modified (rooted) phone could still fake GPS or camera input.
