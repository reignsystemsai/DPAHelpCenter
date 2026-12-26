// DPA Help Center app. The screens are the live pages, so website changes show up without a new build.
const projectId = process.env.DPA_EXPO_PROJECT_ID || ''; // filled in once the Expo project exists
const WHY = 'DPA Help Center uses your location to offer clients only the meeting times you can get to, even when the app is closed.';

module.exports = {
  name: 'DPA Help Center',
  slug: 'dpa-help-center',
  owner: 'www.interpreter.ai',
  scheme: 'dpahelpcenter',
  version: '1.0.0',
  orientation: 'portrait',
  userInterfaceStyle: 'light',
  runtimeVersion: { policy: 'appVersion' },
  ...(projectId ? { updates: { url: `https://u.expo.dev/${projectId}` } } : {}),
  icon: './assets/icon.png',
  platforms: ['ios'],
  ios: {
    bundleIdentifier: 'com.dpahelpcenter.app',
    supportsTablet: false,
    infoPlist: {
      CFBundleDisplayName: 'DPA Help Center',
      ITSAppUsesNonExemptEncryption: false,
      NSMicrophoneUsageDescription: 'DPA Help Center uses the microphone when you talk to Daisy or record a note.',
      NSCameraUsageDescription: 'DPA Help Center uses the camera when you upload a photo or document.',
      NSPhotoLibraryUsageDescription: 'DPA Help Center lets you choose a photo or document to upload.',
    },
  },
  plugins: [
    ['expo-splash-screen', { image: './assets/splash.png', imageWidth: 260, resizeMode: 'contain', backgroundColor: '#FFFFFF' }],
    ['expo-location', { locationAlwaysAndWhenInUsePermission: WHY, locationWhenInUsePermission: WHY, isIosBackgroundLocationEnabled: true }],
    'expo-background-task',
    'expo-secure-store',
    ['expo-notifications', { enableBackgroundRemoteNotifications: false }],
  ],
  extra: projectId ? { eas: { projectId } } : {},
};
