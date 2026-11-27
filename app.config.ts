import type { ExpoConfig } from 'expo/config'

const easProjectId = process.env.EAS_PROJECT_ID ?? ''

const locationMessage =
  'HUNT uses your location during a game you joined to show the boundary, warn you when a hunter is close, and create approximate location pings. Precise coordinates are not shown to opposing players.'

const config: ExpoConfig = {
  name: 'HUNT',
  slug: 'hunt',
  scheme: 'hunt',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#090D12',
  ios: {
    bundleIdentifier: 'com.huntgame.play',
    supportsTablet: true,
    infoPlist: {
      NSLocationWhenInUseUsageDescription: locationMessage,
      NSLocationAlwaysAndWhenInUseUsageDescription:
        'HUNT keeps reading your location while your phone is locked so Pocket Mode can warn you and update the game. You can turn this off by leaving the game.',
      UIBackgroundModes: ['location'],
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.huntgame.play',
    backgroundColor: '#090D12',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#090D12',
    },
    permissions: [
      'ACCESS_COARSE_LOCATION',
      'ACCESS_FINE_LOCATION',
      'ACCESS_BACKGROUND_LOCATION',
      'FOREGROUND_SERVICE',
      'FOREGROUND_SERVICE_LOCATION',
      'POST_NOTIFICATIONS',
      'VIBRATE',
      'WAKE_LOCK',
    ],
  },
  web: {
    output: 'single',
    favicon: './assets/favicon.png',
    backgroundColor: '#090D12',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-asset',
    'expo-font',
    [
      'expo-splash-screen',
      {
        backgroundColor: '#090D12',
        image: './assets/splash-icon.png',
        imageWidth: 180,
      },
    ],
    [
      'expo-location',
      {
        locationWhenInUsePermission: locationMessage,
        locationAlwaysAndWhenInUsePermission:
          'HUNT keeps reading your location while your phone is locked so Pocket Mode can warn you and update the game. You can turn this off by leaving the game.',
        locationAlwaysPermission:
          'HUNT keeps reading your location while your phone is locked so Pocket Mode can warn you and update the game.',
        isIosBackgroundLocationEnabled: true,
        isAndroidBackgroundLocationEnabled: true,
        isAndroidForegroundServiceEnabled: true,
      },
    ],
    [
      'expo-notifications',
      {
        color: '#FF6534',
      },
    ],
  ],
  experiments: {
    typedRoutes: false,
  },
  extra: {
    eas: { projectId: easProjectId },
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL ?? '',
    supabaseAnonKey: process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '',
    appUrl: process.env.EXPO_PUBLIC_APP_URL ?? '',
    mapStyleUrl:
      process.env.EXPO_PUBLIC_MAP_STYLE_URL ??
      'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  },
}

export default config
