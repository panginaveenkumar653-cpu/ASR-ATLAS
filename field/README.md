# ASR ATLAS Field

The Android app for engineers at the site. It has sign-in, My round, site photos, the weekly report, and sending. Everything is kept in an encrypted store and works without a signal.

## Libraries, and why

The versions are the set that Expo SDK 58 is tested with. `npx expo install --check` confirms it.

| Need | Library | Why |
|---|---|---|
| App and builds | Expo 58, React Native 0.88.2 | Builds a normal Android project with native code. Not Expo Go. React Native 0.89 is newer, but this Expo version does not support it. |
| Camera | react-native-vision-camera 5.2.5 | Maintained, and gives the control that a photo overlay needs. Installed with its two required packages. |
| Database | expo-sqlite with SQLCipher | One setting turns encryption on. If a build lacks it, the app refuses to store anything. |
| Secrets | expo-secure-store | Uses Android Keystore. Holds the tokens, the user and the database keys. |
| Network state | NetInfo 12.0.1 | Set to ask our own `/health`, so "Online" means that our server answers. |
| Location and compass | expo-location | Used only while the app is open. Also says if Android reports a mock location. |
| Opacity slider | @react-native-community/slider | The standard Android slider. Works with TalkBack. |
| Voice notes | expo-audio 58, expo-file-system | The recorder of the same Expo version. The second one only reads and deletes the recorder's own file. |
| App version | expo-application | Reads the version of the installed APK. |
| Screens, data, checks | React Navigation 7, TanStack Query 5, Zod 4 | As asked for in the brief. |

## Set up a Windows computer

1. Install Node 24 and Android Studio. Android Studio brings Java and the Android SDK.
2. Put the SDK in a folder without spaces, such as `C:\Android\Sdk`. Set `ANDROID_HOME` to it, and `JAVA_HOME` to the `jbr` folder of Android Studio.
3. Copy this project to a short folder without spaces, such as `C:\atlas\field`. Native builds can fail in a folder with a space in its path.
4. On the phone, switch on Developer options and USB debugging. Connect it. `adb devices` must list it.
5. Copy `.env.example` to `.env` and set `EXPO_PUBLIC_API_URL`.

## Commands

```
npm install
npm run typecheck
npm test
npm run doctor
npm run telugu:sheet      # writes docs/telugu-review.csv for the person who checks the Telugu
npm run check:bundle      # makes the JavaScript of a release, without Android tools
npm run android           # development build on the phone; needs this computer to run
npm run android:release   # release build on the phone; works alone
```

Use the **release** build for the flight mode test. A development build loads its code from the computer, so it does not start without one.

The first release build is signed with a debug key. Make your own key before you give the APK to anyone. Keep that key out of Git.

A test build (`EXPO_PUBLIC_TEST_BUILD=1`) has its own app ID and a TEST label, and it may use plain `http` on a local network. After changing `.env`, `app.config.ts` or a native package, run `npx expo prebuild --clean --platform android` and build again. The `android` folder is generated, so do not edit it.

## Check on a real phone

The automated tests use the real app code and real SQLite files, but pretend native parts. They do not prove encryption, Keystore, GPS or flight mode. Do these by hand:

| Do this | Expect |
|---|---|
| Sign in online. Wait for "Saved for offline at …". Switch on flight mode. Swipe the app away and open it. | My round opens. The bar shows "No signal". A work shows its saved photos. |
| `adb shell am start -a android.intent.action.VIEW -d "atlasfield://works/<ID of another area>"` | "This work is not in your round" |
| The same with the ID of an assigned work | The work opens |
| End the session on the server. Open the app online. | "Sign in again" appears. The round stays open. |
| Log out. Sign in as another engineer. | Only that engineer's works appear. |
| Switch location off | The list is in order of due date, and says so |
| Development build only: `adb exec-out run-as in.asratlas.round cat files/SQLite/<file>.db > copy.db`, using Git Bash. Open it in any SQLite viewer. | It cannot be read |
| Set the phone's font to the largest size | All text can still be read, and the camera button is still on the screen |
| Flight mode on. Take a photo and save it. Note its check code. Swipe the app away, open it, and open the photo. | The same photo and the same check code, with "Checked now: the photo is unchanged since it was taken." |
| Refuse the camera. Refuse location. Switch GPS off from the top of the screen. | Each says what to do. After you do it, the screen goes on by itself. |
| Move the slider, then take a photo | The earlier photo changes on the screen and is **not** in the saved photo |
| Turn the phone sideways | The earlier photo turns with it. The saved photo is upright. |
| Take a photo 500 m away | It gives the distance, asks for a reason, and is marked for review |
| Choose a mock location app in Developer options | "Android reports a mock location" |
| Open the phone's gallery | No photo from this app is there |
| Shake the phone while you take one photo, and take one in a dark room | It warns. If it warns too often or too rarely, change the numbers in `src/capture/quality.ts`. |
| Type a reason when too far away | The keyboard does not cover the box |
| `adb shell dumpsys package in.asratlas.round` and look at "requested permissions" | Camera, microphone, location and internet. No storage or media. |
| Flight mode. My round, tap తెలుగు. Go through all steps, also with the largest text size. | All in Telugu, nothing cut off, and still Telugu after a restart |
| Flight mode. Tap a number on the plan. | The camera opens for that side. After saving, the number shows ✓. |
| Flight mode. Speak a voice note and stop. Then speak, and swipe the app away in the middle. | The first is "Saved on this phone, waiting to be sent". The second is lost, and no sound file stays behind. |

Reports, on a phone and with the real server:

| Do this | Expect |
|---|---|
| Flight mode. Fill a report with a photo and save it. Force close the app. Open it. | "1 report waiting" and "Pending sync". The report opens under My reports. |
| Flight mode off. Tap Sync now twice, quickly. | One report at the server. "Reported, awaiting review". |
| Let the server save the report but cut the network before it answers (for example, stop it with a breakpoint after the save). Then sync again. | Still one report at the server |
| Force close the app while it says "Sending". Open it. | It is sent again, and there is one report |
| Sign in on the web with a **second** account of that area. Open the report from the review list. | Photos and values are the ones from the phone |
| Return the report on the web. Update the round. Correct it. | A new report that names the returned one. The returned one stays in My reports. |
| Fill the storage of the phone, then save | "The report is not saved yet", and the draft is still there |

## What the app expects from the API

Base address: `/api/v1`. These shapes are assumptions until the backend team confirms them. The app checks each reply and shows an error if it differs.

| Call | Sends | Expects |
|---|---|---|
| `POST /auth/login` | `{username, password, client: "field"}` | `{accessToken, refreshToken}` |
| `POST /auth/refresh` | `{client: "field", refreshToken}` | A new `{accessToken, refreshToken}`. 401 only if the session has really ended. |
| `POST /auth/logout` | `{client: "field", refreshToken}` | Any success |
| `GET /me` | | `{id, name, role, jurisdiction: {name}}` |
| `GET /field/my-round?cursor=` | | `{items, total, nextCursor}`; assigned works only |
| `GET /photos/:id/url` | | `{url}`: a short-lived https link that works without our token |
| `GET /config` | | `{gpsLimits: {buildingMetres, roadMetres, weakAccuracyMetres}}` among its other fields. **New: to be agreed.** |
| `GET /health` | | Any answer means online |

One item of `/field/my-round`. `null` means not recorded:

```
id, layer ("roads" | "structures"), name, type, villages[], mandal,
status, sourceStatus, lastVisitAt (UTC), dueDate ("YYYY-MM-DD"),
returned: null or { reportId, reason, deadline, returnedBy, viewpointIds: [id] or null },     **new**: which photos to take again
plan: "building" | "road" | "bridge" | "tank" | null,                                        **new**: what the photo guide draws
geometry: null or GeoJSON Point, LineString or MultiLineString,
viewpoints: [{ id, name, side, lastPhoto: null or { id, takenAt } }],                        **new**: side, see below
stages: [text]                                      the choices for this kind of work; empty = the engineer types it,
quantityItems: [{ item, planned, unit }]            what is measured on this work,
lastAccepted: null or { reportId, reportedAt, stage, progressPercent, expenditure: "1250000.50", workDone, bottleneck, nextAction,
                        quantities: [{ item, done, planned, unit }] }
```

`side` places a photo on the plan: building `front | left | back | right`; road `start | along | end` (`along` in the order of the list); bridge `approachStart | approachEnd | side | under`; tank `front | side | pipe`; `null` = not known. The app never guesses it from the name. It says what is missing.

**`POST /field/voice-notes`** (new), form data: `record` = JSON, `file` = the sound (`audio/mp4`, AAC, one channel, at most 60 seconds). **`GET /field/voice-notes/:id`** asks again. Both reply:

```
{ "id", "state": "pending" }  or  { "id", "state": "ready", "text": "…" }  or  { "id", "state": "failed" }
record = { clientNoteUuid, workId, field: "workDone" | "bottleneck" | "nextAction", language: "te-IN", recordedAt, seconds, sha256, mimeType, appVersion }
```

- The **server** calls the speech service and keeps its key. Use only a service that the district has approved. Until there is one, answer 404: the notes wait on the phone and typing goes on.
- Keep `clientNoteUuid` unique, as for photos. Answer 2xx only after the sound is stored: the phone then deletes its copy.
- `failed` if no words were found. Never send an empty or invented text. 4xx only if this note can never work.
- The district must decide how long the server keeps the sound. It is a person's voice.

**`POST /field/photos`**, form data: `purpose` = `report`, `record` = JSON, `file` = the JPEG. Reply `{ "id" }`.

```
record = { clientPhotoUuid, workId, viewpointId, viewpointName, userId, takenAt, timeZone, utcOffsetMinutes,
           location: null or { latitude, longitude, accuracyMetres, fixedAt, isMock },
           check: { result: "near" | "far" | "weak" | "mock" | "noFix" | "notChecked", distanceMetres, limitMetres },
           needsReview, reviewReason, compass: null or { magneticDegrees, trueDegrees, calibration },
           quality: null or { brightness, sharpness, warnings: ["blurry" | "dark" | "bright"] }, sha256, appVersion }
```

**`POST /field/reports`**, JSON. Reply `{ "id" }`. The photos named in it have been sent before.

```
{ clientReportUuid, workId, correctsReportId, savedAt, appVersion,
  status: "Not started" | "In progress" | "Halted" | "Completed, handover pending", haltedReason, actionOwner,
  nothingChanged, nothingChangedReason, stage, progressPercent, progressExplanation, expenditure: "1250000.50",
  quantities: [{ item, done, planned, unit }], workDone, bottleneck, nextAction, nextVisitDate: "YYYY-MM-DD", clientPhotoUuids }
```

What the server must do, or there will be double or lost reports:

- Keep `clientReportUuid` and `clientPhotoUuid` **unique in the database**. If one comes again, answer 200 with the ID of the record that exists, and create nothing. Two at the same moment must also give one record.
- Answer 2xx only after the record is stored. After a 2xx for the report, the phone deletes its copy of the photos.
- Answer 4xx only if sending the same again can never work. Put a sentence for the engineer in `message`. 408 and 429 are tried again.
- With `nothingChanged: true`, the other values are `null` on purpose. The web page should show the reason, not "Not recorded".
- Check `sha256` against the file, the role, the area, and that the photos belong to this work and user. Refuse "Handed over".
- Decide the week of the report itself. `savedAt` is the clock of the phone.

- The server must refuse works of other areas. The app's own check is only a convenience.
- Every work needs its viewpoints. The app shows exactly what the server gives, and without any, no photo can be taken. Building: front, left, back, right. Road: start, fixed chainages or landmarks, end. Bridge: both approaches, side, underneath where safe. Water tank: front, side, pipe connection.
- Earlier photos should be reduced in size (about 1600 px) so that a round loads on a weak signal.
- If a reply to `/auth/refresh` is lost on the way, the old token is used up and the engineer must sign in again. No report is lost. A short grace period on the server avoids it.

## Photos

- They come only from the camera in this app. There is no gallery, file picker or share route, and a test searches the code for one. Expo's core contains a file library with a folder picker of its own. The app never calls it, and its storage permissions are removed.
- The photo and its record are one row in the encrypted database. No function changes the record, and a second photo from the same viewpoint is added, not swapped.
- The faint earlier photo is only a view on the screen. The saved photo comes straight from the camera.
- **Location** is asked for at the moment of the photo. A location counts only if it arrives after that moment and is newer than every one before. To try again, the photo is taken again, so a photo and its place always belong together. After 30 seconds without one, the photo is marked "Location not available".
- **Check:** distance minus GPS accuracy must be within the limit. It is measured to the building, or to the nearest part of the road.
- **Time** is the phone's clock. The app cannot change it, but a person can change it in the phone's settings. The satellite time of the location is kept beside it, so the server should compare the two and flag a difference.
- **Compass** is a hint only. Android gives the direction of the top edge of the phone, which can be wrong by up to half a turn when the phone is held upright. Do not use it alone to decide "wrong side".
- **Blur and light** only warn. The measured values are kept with the photo.
- The server must repeat the distance, mock and duplicate checks. A changed app could skip those on the phone.

## Reports and sending

- **Draft:** made when the form opens, with its `clientReportUuid`. That UUID never changes. Every change is written at once. There is one draft for each work.
- **Save:** the report, the links to its photos and its place in the queue are one transaction. "Saved on this phone" appears only after it.
- **States:** Draft, Pending sync, Sending, Reported awaiting review, Failed. Accepted and Returned come with the next update of the round.
- **When:** when the app opens or comes to the front, when the signal returns, after signing in, and with Sync now. Android does not wake the app: a report is not sent while the app is closed.
- **Once:** one worker sends, and each report is claimed in the database first (`src/sync/worker.ts`). Photos go first. Only a readable answer with an ID counts as sent. Everything else is unknown and is sent again with the same UUIDs.
- **Waiting:** no signal, 5xx or an unreadable answer: 30 seconds, then twice as long each time, up to 30 minutes. 401: it waits for the sign-in. Other 4xx: "Failed", with the reason. The engineer can send it again, or change it and save again. The UUID stays, because the server never took it.
- **Photos** leave the phone only after the server confirms the whole report. Their records and check codes stay, so the same file is still refused.
- **Rules chosen here, please confirm:** every report needs at least one photo, and one that is not older than 7 days. Expenditure and quantities may stay empty and are then "Not recorded".

## How data is kept

- Each user has an own encrypted file and an own key. Logout removes the tokens and the user, never the file or its key.
- A round is saved in one step. If the signal breaks in the middle, the older round stays.
- A work that is no longer assigned leaves the phone at the next update.
- **Clearing the app's data or uninstalling it deletes unsent reports.** There is no backup, on purpose.
- After logout, a signal is needed to sign in again. The logout screen says so.

## Languages

English is in `src/strings/en.ts`, Telugu in `src/strings/te.ts`. TypeScript and a test refuse a missing text. The switch is on the sign-in screen and on My round. Names, reasons and messages from the server are shown as they come.

**All Telugu text needs review.** A machine wrote it. Run `npm run telugu:sheet`, give the table to a fluent speaker, correct `te.ts`, and add the place of each checked text to `reviewed`. The app shows "needs review" until all are checked.

## Voice notes

- Recorded on the phone and kept in the encrypted database. Android's own file exists only while recording, and is deleted after it, or when the app next opens.
- Sent after the reports, so a note never holds a report up. The text does not join by itself: the engineer corrects it and confirms it, and it is then added to what is typed.
- A note that is not confirmed is not in the report. The last step says so. It stays with the work until it is confirmed or deleted.
- They cannot be played back in the app.
