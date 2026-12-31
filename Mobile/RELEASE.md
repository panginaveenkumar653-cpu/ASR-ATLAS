# Making the signed Android APK

An APK must be signed with **our own key**. Android accepts an update only if it has the same key, so:

- **Keep the key file and its password safe, in two private places.** A lost key cannot be made again.
- Never put the key, its password or `credentials.json` in Git or in a chat.
- Two people in the team should be able to reach it.

**Before replacing an older build that has a different key, sync every report.** Android makes you uninstall the
old app first, and that deletes unsent reports.

For each new APK, raise `version` and `versionCode` in `app.config.js`.

## Way 1: build with Expo's service (no Android Studio needed)

This uploads the app's source code to Expo, so check that ITDA allows it. The code holds no records, photos or
keys. Expo also stores the signing key. It needs a free Expo account, and builds may wait in a queue, so
**do not leave the first one until 5 January**.

    cd Mobile
    npm install -g eas-cli
    eas login
    eas init
    eas env:set --name EXPO_PUBLIC_API_URL --value https://YOUR-SERVER/api/v1 --environment production --visibility plaintext
    eas build -p android --profile production

- `eas init` may ask you to paste a project ID into `app.config.js`. Do that.
- Let it create an Android keystore when it asks. Then save a private copy: run `eas credentials`, choose Android and
  `production`, then `credentials.json`, then download.
- The build ends with a link to the APK.

## Way 2: build on a laptop

Needs the setup in [README.md](README.md), in a folder **without spaces**, such as `C:\atlas\Mobile`.

Make the key once, and keep it outside the project. It asks you to choose a password:

    keytool -genkeypair -v -keystore C:\atlas-key\atlas.jks -alias atlas -keyalg RSA -keysize 2048 -validity 10000

Set the https address in `.env`, with `EXPO_PUBLIC_TEST_BUILD=0`. Then in PowerShell:

```powershell
npm ci
npx expo prebuild --clean --platform android
cd android
.\gradlew.bat assembleRelease
$tools = (Get-ChildItem "$env:ANDROID_HOME\build-tools" | Sort-Object { [version]($_.Name -replace '-.*') } | Select-Object -Last 1).FullName
& "$tools\apksigner.bat" sign --ks C:\atlas-key\atlas.jks --out C:\atlas\atlas-field.apk app\build\outputs\apk\release\app-release.apk
```

The first file is signed with a public debug key. The last command signs it again with ours and asks for the password.

## Check it before giving it to anyone

    & "$tools\apksigner.bat" verify --print-certs C:\atlas\atlas-field.apk
    Get-FileHash C:\atlas\atlas-field.apk
    adb install C:\atlas\atlas-field.apk

- [ ] `verify` shows our certificate. It must **not** say `CN=Android Debug`.
- [ ] The app has no TEST banner, and its server address starts with https.
- [ ] It passes the acceptance test in [README.md](README.md) on two phones.
- [ ] The next APK installs over this one without uninstalling.

| Version | Version code | Commit | SHA-256 | Built on | Installed on |
|---|---|---|---|---|---|
| | | | | | |

Docs used on 31 December 2026: [APK builds](https://docs.expo.dev/build-reference/apk/),
[environment variables](https://docs.expo.dev/eas/environment-variables/),
[credentials](https://docs.expo.dev/app-signing/app-credentials/),
[apksigner](https://developer.android.com/tools/apksigner).
