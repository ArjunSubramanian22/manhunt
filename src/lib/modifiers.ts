import type { GameState, PingStart, PowerUpKind } from '@/domain'

export const MODIFIER_DEFAULTS = {
  powerupsEnabled: false,
  pingStart: 'default' as PingStart,
  pingStartMinutes: 3,
  pingStartCaptures: 2,
  firstAfterSeconds: 180,
  checkSeconds: 60,
  spawnPercent: 40,
  minGapSeconds: 90,
  maxOnMap: 3,
  ttlSeconds: 120,
  collectRadiusM: 15,
  maxUses: 3,
}

export const POWERUP_META: Record<PowerUpKind, { label: string; color: string; detail: string }> = {
  decoy: {
    label: 'Decoy',
    color: '#A855F7',
    detail: 'Your next scheduled ping becomes a false circle inside the field. Hunters do not get your real point.',
  },
  recon: {
    label: 'Recon',
    color: '#27D9E7',
    detail: 'For 15 seconds you see one approximate circle per hunter, at least 60 meters wide. It does not move or update.',
  },
  expose: {
    label: 'Expose',
    color: '#FF5C35',
    detail: 'Force one extra approximate ping on a random free runner. It does not reset the match clock.',
  },
  ghost: {
    label: 'Ghost',
    color: '#28D99A',
    detail: 'Skip your next scheduled ping. The circle already on the map stays. Tags and warnings still work.',
  },
}

export function pingScheduleLabel(game: { pingStart?: GameState['game']['pingStart']; pingStartMinutes?: number; pingStartCaptures?: number }) {
  const start = game.pingStart ?? 'default'
  if (start === 'after_minutes') return `First reveal after ${game.pingStartMinutes ?? 1} min of active play`
  if (start === 'after_captures') return `First reveal after ${game.pingStartCaptures ?? 1} confirmed captures`
  if (start === 'hunters_released') return 'First reveal when hunters are released'
  return 'Standard schedule: first reveal when hunters are released'
}

export function modifiersAreDefault(input: {
  powerupsEnabled: boolean
  pingStart: PingStart
  pingStartMinutes: number
  pingStartCaptures: number
  firstAfterSeconds: number
  checkSeconds: number
  spawnPercent: number
  minGapSeconds: number
  maxOnMap: number
  ttlSeconds: number
  collectRadiusM: number
  maxUses: number
  siteCount: number
}) {
  return (
    !input.powerupsEnabled &&
    input.pingStart === 'default' &&
    input.siteCount === 0 &&
    input.pingStartMinutes === MODIFIER_DEFAULTS.pingStartMinutes &&
    input.pingStartCaptures === MODIFIER_DEFAULTS.pingStartCaptures &&
    input.firstAfterSeconds === MODIFIER_DEFAULTS.firstAfterSeconds &&
    input.checkSeconds === MODIFIER_DEFAULTS.checkSeconds &&
    input.spawnPercent === MODIFIER_DEFAULTS.spawnPercent &&
    input.minGapSeconds === MODIFIER_DEFAULTS.minGapSeconds &&
    input.maxOnMap === MODIFIER_DEFAULTS.maxOnMap &&
    input.ttlSeconds === MODIFIER_DEFAULTS.ttlSeconds &&
    input.collectRadiusM === MODIFIER_DEFAULTS.collectRadiusM &&
    input.maxUses === MODIFIER_DEFAULTS.maxUses
  )
}
