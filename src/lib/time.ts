export function serverOffsetMs(serverNowIso: string, clientNowMs: number): number {
  const serverMs = Date.parse(serverNowIso)
  if (Number.isNaN(serverMs)) return 0
  return serverMs - clientNowMs
}

export function remainingMs(input: {
  endsAt: string | null
  frozen: boolean
  frozenRemainingMs: number
  offsetMs: number
  clientNowMs: number
}): number {
  if (input.frozen) return Math.max(0, input.frozenRemainingMs)
  if (!input.endsAt) return 0
  const end = Date.parse(input.endsAt)
  if (Number.isNaN(end)) return 0
  return Math.max(0, end - (input.clientNowMs + input.offsetMs))
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(seconds).padStart(2, '0')
  if (hours > 0) return `${String(hours).padStart(2, '0')}:${mm}:${ss}`
  return `${mm}:${ss}`
}

export function formatSpan(seconds: number): string {
  const safe = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(safe / 60)
  const rest = safe % 60
  if (minutes <= 0) return `${rest}s`
  if (rest === 0) return `${minutes} min`
  return `${minutes}m ${rest}s`
}
