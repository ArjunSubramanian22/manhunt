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
