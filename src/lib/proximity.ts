import type { Proximity } from '@/domain'

const RANK: Record<Proximity, number> = {
  unknown: -1,
  safe: 0,
  near: 1,
  warning: 2,
  danger: 3,
}

export function rawProximity(distanceM: number): Exclude<Proximity, 'unknown'> {
  if (distanceM <= 25) return 'danger'
  if (distanceM <= 50) return 'warning'
  if (distanceM <= 80) return 'near'
  return 'safe'
}

export function nextProximity(previous: Proximity | null, distanceM: number | null, reliable: boolean): Proximity {
  if (!reliable || distanceM == null) return 'unknown'
  const raw = rawProximity(distanceM)
  if (previous == null || previous === 'unknown') return raw
  if (RANK[raw] >= RANK[previous]) return raw
  const exit = previous === 'danger' ? 37 : previous === 'warning' ? 62 : previous === 'near' ? 92 : 0
  if (distanceM <= exit) return previous
  return raw
}
