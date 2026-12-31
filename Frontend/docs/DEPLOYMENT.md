# Putting the web app online

The website and the API must share **one https address**. Sign-in uses a cookie, and the phone app needs
https too. The simplest way is to let the Express server also serve the built website.

ITDA must approve the host first, because it will hold government records and site photos.

## 1. Settings

The website has only two settings, used when it is built. Copy `.env.example` to `.env.production`:

    VITE_BASEMAP_TILES=
    VITE_BASEMAP_ATTRIBUTION=

Both can be read by anyone in the browser. **Passwords, database addresses, storage keys and AI keys belong
in the server's own settings, never here.** `API_PROXY_TARGET` is not used online.

## 2. Build

    cd Frontend
    npm ci
    npm test
    npm run build

The website is now in `dist/`. Build again after every change to the code or `.env.production`.

## 3. Serve it from Express 5

Put the headers before all routes, and the website after all `/api/v1` routes:

```js
import path from 'node:path'

const dist = path.resolve('../Frontend/dist') // change this to where dist is on the server

app.set('trust proxy', 1) // only if exactly one https proxy stands in front of Express

app.use((_request, response, next) => {
  response.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "img-src 'self' data: blob:",   // add the photo storage address and the base map address
      "connect-src 'self'",           // add the base map address
      "worker-src 'self' blob:",
      "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
    ].join('; '),
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'geolocation=(self), camera=(), microphone=()',
  })
  next()
})

// ... the /api/v1 routes and Socket.IO go here ...

app.use('/api', (_request, response) => response.status(404).json({}))
app.use('/assets', express.static(path.join(dist, 'assets'), { immutable: true, maxAge: '1y', fallthrough: false }))
app.get('/{*page}', (_request, response) =>
  response.sendFile(path.join(dist, 'index.html'), { headers: { 'Cache-Control': 'no-cache' } }))
```

The last line lets a link such as `/works/123` open directly. If photos or the base map are missing online but
work locally, the browser console names the address to add to `Content-Security-Policy`.

The host must also:
- allow WebSocket connections, for live updates
- send http visitors to https
- set the session cookie with `Secure`, `HttpOnly` and `SameSite=Lax` (Phase 3)

## 4. Check the live address

- [ ] The address opens with https and no warning. The http address moves to https.
- [ ] Sign in, open a work and refresh. The same work opens.
- [ ] The dashboard says "Live updates on".
- [ ] A photo opens. The map draws. The console (F12) shows no blocked address.
- [ ] Open the page source and files in F12. There is no password or key.
- [ ] Both checks in [FIELD_TEST.md](FIELD_TEST.md) pass against the live address.

## 5. Go back to the last version

Before each update, copy the working `dist` folder to `dist-previous`. To go back, swap the two folders.
Tell the backend teammate first if the API has changed too.

## Freeze: 5 January, 6 pm

- [ ] Tests, build and both checks pass.
- [ ] The website, the APK and the server come from the same commit. Write its ID here: ____________
- [ ] The signed APK is on both test phones, and a copy is kept with its SHA-256.
- [ ] After this, only fix something that stops the demonstration, and run every check again.

Android steps are in [../../Mobile/RELEASE.md](../../Mobile/RELEASE.md).
