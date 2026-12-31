import type { ExpoConfig } from 'expo/config'

const isTestBuild = process.env.EXPO_PUBLIC_TEST_BUILD === '1'

const config: ExpoConfig = {
  name: isTestBuild ? 'ASR ATLAS Field TEST' : 'ASR ATLAS Field',
  slug: 'asr-atlas-field-app',
  scheme: 'atlasfield',
  version: '0.1.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  icon: './assets/icon.png',
  platforms: ['android'],
  android: {
    // A test build has its own ID, so it never shares data with the real app.
    package: isTestBuild ? 'in.asratlas.round.test' : 'in.asratlas.round',
    versionCode: 1, // raise by 1 for every APK given to users
    allowBackup: false, // reports and keys must not go to a Google backup
    permissions: ['android.permission.CAMERA', 'android.permission.RECORD_AUDIO', 'android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
    // The microphone is only for voice notes, while the app is open. No gallery, no location while the app is closed, nothing drawn over other apps.
    blockedPermissions: [
      'android.permission.FOREGROUND_SERVICE_MICROPHONE', 'android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK', 'android.permission.READ_EXTERNAL_STORAGE', 'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.READ_MEDIA_IMAGES', 'android.permission.READ_MEDIA_VIDEO', 'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
      'android.permission.ACCESS_BACKGROUND_LOCATION', 'android.permission.SYSTEM_ALERT_WINDOW', 'android.permission.VIBRATE',
    ],
    adaptiveIcon: { backgroundColor: '#E6F4FE', foregroundImage: './assets/android-icon-foreground.png', backgroundImage: './assets/android-icon-background.png', monochromeImage: './assets/android-icon-monochrome.png' },
  },
  plugins: [
    ['expo-sqlite', { useSQLCipher: true }], // the encrypted database
    'expo-secure-store',
    'expo-location',
    ['expo-audio', { enableBackgroundPlayback: false, enableBackgroundRecording: false }],
    'expo-dev-client',
    ['expo-build-properties', { android: { usesCleartextTraffic: isTestBuild } }], // plain http only in a test build
  ],
}
export default config
