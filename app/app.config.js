// FT Homebuyers for iPhone. Homes are made up until the MLS feed is on.
const projectId = 'a32858e2-923c-4ac9-89d3-2b193544da23'; // Expo project @www.interpreter.ai/ft-homebuyers

module.exports = {
  name: 'FT Homebuyers', slug: 'ft-homebuyers', owner: 'www.interpreter.ai', scheme: 'fthomebuyers', version: '1.0.0',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon.png', platforms: ['ios', 'web'],
  ios: { bundleIdentifier: 'com.fthomebuyers.app', supportsTablet: false, infoPlist: { ITSAppUsesNonExemptEncryption: false } },
  web: { output: 'single', bundler: 'metro' },
  ...(process.env.PREVIEW ? { experiments: { baseUrl: '/app-preview/run' } } : {}),
  extra: { eas: { projectId } },
  plugins: [['expo-splash-screen', { image: './assets/icon.png', imageWidth: 160, resizeMode: 'contain', backgroundColor: '#021124' }]],
};
