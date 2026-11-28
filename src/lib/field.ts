import type { GameState, Proximity, Track } from '@/domain'
import { roleColor } from '@/theme'

export const PROXIMITY_COPY: Record<Proximity, { label: string; detail: string; tone: 'safe' | 'near' | 'danger' | 'critical' | 'unknown' }> = {
  safe: { label: 'SAFE', detail: 'No hunter is inside 80 meters.', tone: 'safe' },
  near: { label: 'NEARBY', detail: 'A hunter is within 80 meters. No direction is given.', tone: 'near' },
  warning: { label: 'DANGER', detail: 'A hunter is within 50 meters. No direction is given.', tone: 'danger' },
  danger: { label: 'CRITICAL', detail: 'A hunter is within 25 meters. No direction is given.', tone: 'critical' },
  unknown: { label: 'NO FIX', detail: 'Hunter distance is not reliable yet.', tone: 'unknown' },
}

export function infectionProgress(state: GameState) {
  const converted = state.stats.confirmedTags
  const remaining = state.stats.survivingRunners
  const original = Math.max(1, converted + remaining)
  return { converted, remaining, original, ratio: Math.min(1, converted / original) }
}

type Marker = {
  id: string
  latitude: number
  longitude: number
  label: string
  color: string
  role: 'hunter' | 'runner' | 'referee'
}

function markerLabel(nickname: string, ageSeconds: number, stale: boolean, connected: boolean) {
  if (!connected) return `${nickname} · OFFLINE`
  if (stale || ageSeconds > 15) return `${nickname} · STALE ${ageSeconds}s`
  return nickname
}

/** Points the server already filtered. Runners drop any hunter point that slips through. */
export function fieldMarkers(state: GameState): Marker[] {
  const seen = new Set<string>()
  const points: Marker[] = []
  const add = (point: Marker) => {
    if (state.me.role === 'runner' && point.role === 'hunter') return
    if (seen.has(point.id)) return
    seen.add(point.id)
    points.push(point)
  }
  for (const mate of state.teammates) {
    add({
      id: mate.memberId,
      latitude: mate.lat,
      longitude: mate.lng,
      label: markerLabel(mate.nickname, mate.ageSeconds, mate.ageSeconds > 15, true),
      color: roleColor(mate.role),
      role: mate.role,
    })
  }
  for (const track of state.tracks ?? []) add(trackMarker(track))
  if (state.me.role === 'referee') {
    for (const mate of state.refereeLocations) {
      add({
        id: mate.memberId,
        latitude: mate.lat,
        longitude: mate.lng,
        label: markerLabel(mate.nickname, mate.ageSeconds, mate.ageSeconds > 15, true),
        color: roleColor(mate.role),
        role: mate.role,
      })
    }
  }
  return points
}

function trackMarker(track: Track): Marker {
  return {
    id: track.memberId,
    latitude: track.lat,
    longitude: track.lng,
    label: markerLabel(track.nickname, track.ageSeconds, track.stale, track.connected),
    color: roleColor(track.role),
    role: track.role,
  }
}
