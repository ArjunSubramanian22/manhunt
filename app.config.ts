import type { ExpoConfig } from 'expo/config'

function publicClientKey(...candidates: Array<string | undefined>) {
  for (const candidate of candidates) {
    const value = candidate?.trim() ?? ''
    if (!value || value.startsWith('sb_secret_')) continue
    if (value.startsWith('eyJ')) {
      try {
        const segment = value.split('.')[1] ?? ''
        const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
        const payload = JSON.parse(Buffer.from(padded, 'base64url').toString()) as { role?: string }
        if (payload.role === 'service_role') continue
      } catch {
        return value
      }
    }
    return value
  }
  return ''
}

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
    supabaseUrl: process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '',
    supabaseAnonKey: publicClientKey(
      process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
      process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    ),
    appUrl: process.env.EXPO_PUBLIC_APP_URL ?? '',
    mapStyleUrl:
      process.env.EXPO_PUBLIC_MAP_STYLE_URL ??
      'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  },
}

export default config
