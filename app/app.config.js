// FT Homebuyers for iPhone. The server decides: made-up homes until launch, then real ones, with no new build.
const projectId = 'a32858e2-923c-4ac9-89d3-2b193544da23'; // Expo project @www.interpreter.ai/ft-homebuyers

module.exports = {
  name: 'FT Homebuyers', slug: 'ft-homebuyers', owner: 'www.interpreter.ai', scheme: 'fthomebuyers', version: '1.0.0',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon.png', platforms: ['ios', 'web'],
  ios: { bundleIdentifier: 'com.fthomebuyers.app', supportsTablet: false, infoPlist: { ITSAppUsesNonExemptEncryption: false, NSLocationWhenInUseUsageDescription: 'FT Homebuyers does not ask for your location. The map only shows homes.' } },
  web: { output: 'single', bundler: 'metro' },
  ...(process.env.PREVIEW ? { experiments: { baseUrl: process.env.EXPO_PUBLIC_NEXT ? '/next' : '/m' } } : {}),
  extra: { eas: { projectId } },
  // Free updates: phones pick these up when the app opens, no TestFlight build. Raise runtimeVersion only when a new native piece is added, and send a build with it.
  runtimeVersion: '1', updates: { url: `https://u.expo.dev/${projectId}`, checkAutomatically: 'ON_LOAD', fallbackToCacheTimeout: 4000 },
  plugins: [['expo-notifications', { mode: 'production' }], ['expo-image-picker', { photosPermission: 'Choose your profile photo.', cameraPermission: false, microphonePermission: 'Talk to Daisy to find homes without typing.' }], ['expo-audio', { microphonePermission: 'Talk to Daisy to find homes without typing.' }], ['expo-splash-screen', { image: './assets/icon.png', imageWidth: 160, resizeMode: 'contain', backgroundColor: '#021124' }]],
};
