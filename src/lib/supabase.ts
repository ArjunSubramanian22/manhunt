import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { isConfigured, supabaseAnonKey, supabaseUrl } from '@/env'
import { kv } from '@/storage/kv'

let client: SupabaseClient | null = null

export function getSupabase() {
  if (!isConfigured()) {
    throw new Error('Add the Supabase URL and anon key before playing.')
  }
  if (!client) {
    client = createClient(supabaseUrl, supabaseAnonKey, {
      auth: {
        storage: kv,
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  }
  return client
}
