# ATLAS Field (Android)

React Native app for field engineers, built with Expo SDK 58. It works without a signal.

## Libraries, checked against the official docs on 31 December 2026

| Need | Library | Why |
|---|---|---|
| Camera | [expo-camera](https://docs.expo.dev/versions/latest/sdk/camera/) | Live capture with no gallery permission |
| Location | [expo-location](https://docs.expo.dev/versions/latest/sdk/location/) | Accuracy value and a flag for fake GPS |
| Database | [expo-sqlite](https://docs.expo.dev/versions/latest/sdk/sqlite/) with SQLCipher | Reports and photos are encrypted in one file |
| Key storage | [expo-secure-store](https://docs.expo.dev/versions/latest/sdk/securestore/) | Keeps the database key and sign-in token in protected storage |

SQLCipher does not run in Expo Go. Without it, Android would store data unencrypted and give no error,
so the app checks for it at the start and refuses to run.

## Set up a Windows laptop (once)

1. Install Node.js 24.15 or newer, JDK 17 (`winget install Microsoft.OpenJDK.17`) and Android Studio.
2. In Android Studio, open SDK Manager. Install Android SDK Platform 37.0, Build-Tools and Platform-Tools.
3. Set `JAVA_HOME` and `ANDROID_HOME`, and add `%ANDROID_HOME%\platform-tools` to `Path`.
   See the [Expo guide](https://docs.expo.dev/get-started/set-up-your-environment/).
4. Use folders **without spaces** for the SDK and the project, for example `C:\Android\Sdk` and `C:\atlas`.
   Android's native build tools often fail on paths with spaces, such as a user name with a space.
5. On each phone, turn on Developer options and USB debugging. `adb devices` must list it as `device`.

## Run the tests (no phone needed)

    cd Mobile
    npm install
    npm test

They use real SQLite files and a real local server, but not encryption, the camera or GPS.

## Install on a phone

    Copy-Item .env.example .env     # then set the server address
    npm run android:release

Use the **release** build for field tests. A debug build loads its code from the laptop, so it cannot
restart in flight mode. For tests, set `EXPO_PUBLIC_TEST_BUILD=1`: it allows an http address such as
`http://192.168.1.10:4000/api/v1`, shows a TEST banner and marks every report as a test entry.
After changing `.env` or `app.config.js`, run `npx expo prebuild --clean --platform android` first.
This build is signed with a debug key. For the real one, follow [RELEASE.md](RELEASE.md).

## Acceptance test, on two real phones

| Step | Phone 1 | Phone 2 |
|---|---|---|
| Model and Android version | | |
| 1. Sign in online. Assigned works appear | | |
| 2. Turn on flight mode. Turn Location on | | |
| 3. Take a photo, fill the form, tap "Save on this phone" | | |
| 4. It shows "Pending sync". Write down the report number | | |
| 5. Force stop the app in Android settings, then open it. The report is still there | | |
| 6. Turn off flight mode. Tap "Sync now" twice | | |
| 7. It shows "Received by the server" | | |
| 8. The database has exactly one row with that report number, and its photo opens | | |

Also check on each phone:

- [ ] There is no gallery or file button anywhere. Android's app settings list only Camera and Location.
- [ ] The first photo from a viewpoint says baseline. The next one shows the earlier photo faintly,
      and the two line up.
- [ ] Turn off the Wi-Fi router in the middle of a photo upload, then turn it on. Still one report.
- [ ] With Location off, the report can be saved and says GPS is missing.
- [ ] Standing well away from the work shows the distance flag, and saving still works.
- [ ] A returned report shows its reason and deadline, and only a new live photo can answer it.
- [ ] Sign out with a report waiting, sign in as another engineer: the first report is not visible.
      Sign in as the first engineer again: it is still there and can be sent.

## Known limits

- Reports are sent while the app is open. Android does not wake the app to send them.
- Answers typed in the form are lost if Android closes the app before "Save on this phone".
- Uninstalling the app or clearing its data deletes unsent reports.
- The phone's clock can be wrong, so the server also saves its own time.
- A modified (rooted) phone could still fake GPS or camera input.
