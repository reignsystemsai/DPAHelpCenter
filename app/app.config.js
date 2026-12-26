// FT Homebuyers for iPhone. Version 1 is the DPA side. Home search and showings come in an update once the MLS feed is on.
module.exports = {
  name: 'FT Homebuyers', slug: 'ft-homebuyers', owner: 'www.interpreter.ai', scheme: 'fthomebuyers', version: '1.0.0',
  orientation: 'portrait', userInterfaceStyle: 'light', icon: './assets/icon.png', platforms: ['ios', 'web'],
  ios: { bundleIdentifier: 'com.fthomebuyers.app', supportsTablet: false, infoPlist: { ITSAppUsesNonExemptEncryption: false } },
  web: { output: 'single', bundler: 'metro' },
  ...(process.env.PREVIEW ? { experiments: { baseUrl: '/app-preview/run' } } : {}),
  plugins: [['expo-splash-screen', { image: './assets/icon.png', imageWidth: 160, resizeMode: 'contain', backgroundColor: '#021124' }]],
};
