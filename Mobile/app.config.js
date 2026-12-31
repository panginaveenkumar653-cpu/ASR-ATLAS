const isTestBuild = process.env.EXPO_PUBLIC_TEST_BUILD === '1'

module.exports = {
  expo: {
    name: isTestBuild ? 'ATLAS Field TEST' : 'ATLAS Field',
    slug: 'asr-atlas-field',
    version: '0.1.0',
    orientation: 'portrait',
    icon: './assets/icon.png',
    platforms: ['android'],
    android: {
      // A test build has its own ID, so it never shares data with the real app.
      package: isTestBuild ? 'in.asratlas.field.test' : 'in.asratlas.field',
      versionCode: 1, // raise by 1 for every APK given to users
      allowBackup: false, // photos and reports must not go to Google backup
      permissions: ['android.permission.CAMERA', 'android.permission.ACCESS_FINE_LOCATION', 'android.permission.ACCESS_COARSE_LOCATION'],
      // No microphone and no way to read the gallery or shared files.
      blockedPermissions: [
        'android.permission.RECORD_AUDIO',
        'android.permission.READ_EXTERNAL_STORAGE',
        'android.permission.WRITE_EXTERNAL_STORAGE',
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
        'android.permission.READ_MEDIA_VISUAL_USER_SELECTED',
        'android.permission.ACCESS_BACKGROUND_LOCATION',
      ],
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/android-icon-foreground.png',
        backgroundImage: './assets/android-icon-background.png',
        monochromeImage: './assets/android-icon-monochrome.png',
      },
    },
    plugins: [
      ['expo-sqlite', { useSQLCipher: true }], // encrypted database
      ['expo-camera', { recordAudioAndroid: false, barcodeScannerEnabled: false }],
      'expo-location',
      'expo-secure-store',
      ['expo-build-properties', { android: { usesCleartextTraffic: isTestBuild } }],
    ],
  },
}
