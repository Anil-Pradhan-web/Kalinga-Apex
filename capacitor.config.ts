import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.anilpradhan.kalingaapex',
  appName: 'Kalinga Apex',
  webDir: 'dist',
  backgroundColor: '#070b14',
  android: {
    backgroundColor: '#070b14',
    allowMixedContent: false,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
