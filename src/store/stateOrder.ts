/** Keep an earlier pending refresh. A timer that already came due must not block the next one. */
export function shouldReplaceScheduledRefresh(hasTimer: boolean, existingDue: number, newDue: number, now: number) {
  if (!hasTimer || existingDue <= now) return true
  return newDue < existingDue
}

export function shouldAcceptState(
  current: { code: string; serverNow: string } | null,
  incoming: { code: string; serverNow: string },
  activeCode: string | null,
) {
  if (!activeCode || incoming.code !== activeCode) return false
  if (!current || current.code !== incoming.code) return true
  const next = Date.parse(incoming.serverNow)
  const previous = Date.parse(current.serverNow)
  if (!Number.isFinite(next) || !Number.isFinite(previous)) return true
  return next >= previous
}
