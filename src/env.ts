import Constants from 'expo-constants'

const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string
  supabaseAnonKey?: string
  appUrl?: string
  mapStyleUrl?: string
}

export const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || extra.supabaseUrl || ''
export const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || extra.supabaseAnonKey || ''
export const configuredAppUrl = process.env.EXPO_PUBLIC_APP_URL || extra.appUrl || ''
export const mapStyleUrl =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL ||
  extra.mapStyleUrl ||
  'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json'

export function isConfigured() {
  return Boolean(supabaseUrl && supabaseAnonKey)
}

export function invitationUrl(code: string) {
  const webOrigin =
    configuredAppUrl ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  const base = webOrigin.replace(/\/$/, '')
  return base ? `${base}/join?code=${code}` : `join?code=${code}`
}
