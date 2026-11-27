import Constants from 'expo-constants'
import { isSecretSupabaseKey, publicSupabaseKey } from '@/lib/supabase-key'

const extra = (Constants.expoConfig?.extra ?? {}) as {
  supabaseUrl?: string
  supabaseAnonKey?: string
  appUrl?: string
  mapStyleUrl?: string
}

const suppliedKeys = [
  process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  extra.supabaseAnonKey,
]

export const supabaseUrl =
  process.env.EXPO_PUBLIC_SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || extra.supabaseUrl || ''
export const supabaseKeyError = suppliedKeys.some((value) => value && isSecretSupabaseKey(value))
  ? 'The Supabase key in this app is a secret key. Use the publishable key.'
  : ''
export const supabaseAnonKey = supabaseKeyError ? '' : publicSupabaseKey(...suppliedKeys)
export const configuredAppUrl = process.env.EXPO_PUBLIC_APP_URL || extra.appUrl || ''
export const mapStyleUrl =
  process.env.EXPO_PUBLIC_MAP_STYLE_URL || 'https://tiles.openfreemap.org/styles/bright'

export function isConfigured() {
  return Boolean(supabaseUrl && supabaseAnonKey) && !supabaseKeyError
}

export function invitationUrl(code: string) {
  const webOrigin =
    configuredAppUrl ||
    (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '')
  const base = webOrigin.replace(/\/$/, '')
  return base ? `${base}/join?code=${code}` : `join?code=${code}`
}
