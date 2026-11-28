import type { GameState } from '@/domain'

type Payload = GameState['events'][number]['payload']

function text(payload: Payload, key: string) {
  const value = payload[key]
  if (typeof value === 'string' || typeof value === 'number') return String(value)
  return ''
}

/** Human label for a recorded match event. Returns null for bookkeeping noise. */
export function describeEvent(type: string, payload: Payload): string | null {
  switch (type) {
    case 'tag_confirmed':
      return payload.mode === 'infection'
        ? `${text(payload, 'hunter')} infected ${text(payload, 'runner')}`.trim()
        : `${text(payload, 'hunter')} tagged ${text(payload, 'runner')}`.trim()
    case 'tag_review':
      return `${text(payload, 'hunter')} asked the host to review a tag on ${text(payload, 'runner')}`.trim()
    case 'tag_disputed':
      return `${text(payload, 'runner')} disputed ${text(payload, 'hunter')}`.trim()
    case 'tag_rejected':
      return 'A tag was rejected'
    case 'jailbreak':
      return null
    case 'game_started':
      return 'Match started'
    case 'hunt_started':
      return 'Hunters released'
    case 'paused':
      return `Paused by ${text(payload, 'by')}`.trim()
    case 'resumed':
      return `Resumed by ${text(payload, 'by')}`.trim()
    case 'finished':
      return 'Match finished'
    case 'cancelled':
      return `Cancelled by ${text(payload, 'by')}`.trim()
    case 'player_left':
      return `${text(payload, 'nickname')} left`.trim()
    case 'player_removed':
      return `${text(payload, 'nickname')} was removed`.trim()
    case 'powerup_collected':
      return `${text(payload, 'nickname')} collected ${text(payload, 'kind')}`.trim()
    case 'powerup_activated':
      return `${text(payload, 'nickname')} used ${text(payload, 'kind')}`.trim()
    case 'powerup_spawned':
      return `A ${text(payload, 'kind')} pickup appeared`.trim()
    case 'options_updated':
      return payload.powerups === true ? 'Power-ups turned on' : 'Match options updated'
    default:
      return null
  }
}

export function eventOffsetLabel(createdAt: string, startedAt: string | null) {
  if (!startedAt) return 'Lobby'
  const delta = Date.parse(createdAt) - Date.parse(startedAt)
  if (Number.isNaN(delta)) return ''
  const sign = delta < 0 ? '-' : ''
  const total = Math.abs(Math.round(delta / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${sign}${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`
}
