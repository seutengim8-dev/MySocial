import type { CapacitorConfig } from '@capacitor/cli';

const serverUrl = process.env.MYSOCIAL_SERVER_URL?.trim().replace(/\/+$/, '');

const config: CapacitorConfig = {
  appId: 'com.seutengim8.mysocial',
  appName: 'MySocial',
  webDir: 'public',
  server: {
    androidScheme: 'https',
    ...(serverUrl ? { url: serverUrl } : {})
  },
  plugins: {
    PushNotifications: { presentationOptions: ['badge', 'sound', 'alert'] }
  }
};

export default config;
