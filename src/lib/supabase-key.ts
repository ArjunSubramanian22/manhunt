function jwtRole(token: string): string | null {
  const segment = token.split('.')[1]
  if (!segment) return null
  try {
    const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    const pad = '='.repeat((4 - (padded.length % 4)) % 4)
    const payload = JSON.parse(globalThis.atob(padded + pad)) as { role?: unknown }
    return typeof payload.role === 'string' ? payload.role : null
  } catch {
    return null
  }
}

/** True for a secret or service-role key, which must never be shipped in the app. */
export function isSecretSupabaseKey(value: string): boolean {
  const token = value.trim()
  if (!token) return false
  if (token.startsWith('sb_secret_')) return true
  if (!token.startsWith('eyJ')) return false
  return jwtRole(token) === 'service_role'
}

/** First candidate that is present and is not a secret key. */
export function publicSupabaseKey(...candidates: Array<string | undefined>): string {
  for (const candidate of candidates) {
    const value = candidate?.trim() ?? ''
    if (!value || isSecretSupabaseKey(value)) continue
    return value
  }
  return ''
}
