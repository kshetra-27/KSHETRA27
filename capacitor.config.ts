import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.kshetra27.delivery',
  appName: 'KSHETRA27',
  webDir: 'www',
  android: {
    allowMixedContent: false
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      backgroundColor: '#174b36',
      showSpinner: false
    }
  }
};

export default config;
