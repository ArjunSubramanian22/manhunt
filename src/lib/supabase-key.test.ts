import { describe, expect, it } from 'vitest'
import { isSecretSupabaseKey, publicSupabaseKey } from '@/lib/supabase-key'

function jwt(role: string) {
  const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url')
  const payload = Buffer.from(JSON.stringify({ role })).toString('base64url')
  return `${header}.${payload}.sig`
}

describe('supabase client key', () => {
  it('accepts a publishable key and a legacy anon JWT', () => {
    expect(isSecretSupabaseKey('sb_publishable_example')).toBe(false)
    expect(isSecretSupabaseKey(jwt('anon'))).toBe(false)
  })

  it('rejects secret and service-role keys', () => {
    expect(isSecretSupabaseKey('sb_secret_example')).toBe(true)
    expect(isSecretSupabaseKey(jwt('service_role'))).toBe(true)
  })

  it('skips a secret key and keeps the publishable key', () => {
    expect(publicSupabaseKey('sb_secret_example', 'sb_publishable_example')).toBe('sb_publishable_example')
    expect(publicSupabaseKey(jwt('service_role'))).toBe('')
  })
})
