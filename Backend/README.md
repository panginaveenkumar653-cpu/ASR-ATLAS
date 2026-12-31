# ASR ATLAS API

Express 5, with accounts and sessions in a SQLite file. Needs Node.js 24.15 or newer. In PowerShell:

    cd Backend
    npm install
    npm run add-user     # once for each person; you choose the password
    npm start            # keep this window open

Then run the website from `../Frontend` with `npm run dev`. `npm test` runs the tests.

## What is built

Only the session part of [Phase 3](../Frontend/docs/API_CONTRACT_PHASE3.md): `GET`, `POST` and `DELETE /api/v1/session`.
Every other address answers 401 without a session and 404 with one, so the website says "Data not available".
There is no live-update server yet, so pages say "Live updates off".

New endpoints go in `src/app.js` below the session check. Each must check `request.user.role` and areas itself.
Accounts are in `data/atlas.db`, which Git ignores.
The `/auth/login` calls used by `../web` are not built.
