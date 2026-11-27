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
      return `${text(payload, 'hunter')} tagged ${text(payload, 'runner')}`.trim()
    case 'tag_disputed':
      return `${text(payload, 'runner')} disputed ${text(payload, 'hunter')}`.trim()
    case 'tag_rejected':
      return 'A tag was rejected'
    case 'jailbreak':
      return `${text(payload, 'by')} freed ${text(payload, 'released')} from jail`.trim()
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
    default:
      return null
  }
}
