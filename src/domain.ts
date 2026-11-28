import { z } from 'zod'

export const AVATARS = [
  'wolf',
  'fox',
  'hawk',
  'lynx',
  'bear',
  'owl',
  'viper',
  'stag',
  'pike',
  'crow',
  'moth',
  'bison',
] as const

export const GAME_MODES = ['classic', 'infection'] as const
export const GAME_PHASES = ['lobby', 'head_start', 'active', 'paused', 'finished', 'cancelled'] as const
export const ROLES = ['hunter', 'runner', 'referee'] as const
export const PLAYER_STATUSES = ['active', 'jailed', 'eliminated', 'disconnected'] as const
export const PROXIMITY = ['safe', 'near', 'warning', 'danger', 'unknown'] as const
export const POWERUPS = ['decoy', 'recon', 'expose', 'ghost'] as const
export const PING_STARTS = ['default', 'hunters_released', 'after_minutes', 'after_captures'] as const

export const LIMITS = {
  radiusMin: 50,
  radiusMax: 1000,
  huntersMin: 1,
  huntersMax: 49,
  playersMin: 2,
  playersMax: 50,
  headStartMin: 0,
  headStartMax: 600,
  durationMin: 300,
  durationMax: 5400,
  pingMin: 30,
  pingMax: 180,
  pingRadiusMin: 15,
  pingRadiusMax: 100,
  holdMin: 3,
  holdMax: 20,
} as const

export const DEFAULTS = {
  mode: 'infection' as const,
  role: 'runner' as const,
  radiusM: 200,
  hunterCount: 5,
  maxPlayers: 50,
  headStartSeconds: 120,
  durationSeconds: 25 * 60,
  pingIntervalSeconds: 90,
  pingRadiusM: 35,
  jailbreakEnabled: true,
  jailbreakHoldSeconds: 5,
  jailRadiusM: 25,
}

const timestampSchema = z.string().min(10)

export const memberSchema = z.object({
  memberId: z.string().uuid(),
  nickname: z.string(),
  avatar: z.string(),
  role: z.enum(ROLES),
  isHost: z.boolean(),
  status: z.enum(PLAYER_STATUSES),
  locationReady: z.boolean(),
  backgroundReady: z.boolean(),
  connected: z.boolean(),
  lastSeenAt: timestampSchema.nullable(),
})

export const revealSchema = z.object({
  memberId: z.string().uuid(),
  nickname: z.string(),
  centerLat: z.number(),
  centerLng: z.number(),
  radiusM: z.number(),
  accuracyM: z.number(),
  sampledAt: timestampSchema,
  ageSeconds: z.number(),
  stale: z.boolean(),
  source: z.enum(['ping', 'expose']).optional(),
})

export const trackSchema = z.object({
  memberId: z.string().uuid(),
  nickname: z.string(),
  role: z.enum(ROLES),
  status: z.enum(PLAYER_STATUSES),
  lat: z.number(),
  lng: z.number(),
  accuracyM: z.number(),
  ageSeconds: z.number(),
  stale: z.boolean(),
  connected: z.boolean(),
})

export const teammateSchema = z.object({
  memberId: z.string().uuid(),
  nickname: z.string(),
  role: z.enum(ROLES),
  status: z.enum(PLAYER_STATUSES),
  lat: z.number(),
  lng: z.number(),
  accuracyM: z.number(),
  ageSeconds: z.number(),
})

export const tagTargetSchema = z.object({
  memberId: z.string().uuid(),
  nickname: z.string(),
  avatar: z.string(),
  band: z.enum(['contact', 'near']),
})

export const pendingTagSchema = z.object({
  id: z.string().uuid(),
  hunterMemberId: z.string().uuid(),
  runnerMemberId: z.string().uuid(),
  hunterNickname: z.string(),
  runnerNickname: z.string(),
  status: z.enum(['pending', 'disputed']),
  createdAt: timestampSchema,
  expiresAt: timestampSchema,
})

export const joinRequestSchema = z.object({
  id: z.string().uuid(),
  nickname: z.string(),
  avatar: z.string(),
  createdAt: timestampSchema,
})

export const gameEventSchema = z.object({
  id: z.number(),
  type: z.string(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])),
  actorMemberId: z.string().uuid().nullable(),
  createdAt: timestampSchema,
})

export const jailbreakSchema = z.object({
  reason: z.enum(['disabled', 'unavailable', 'no_prisoners', 'holding', 'ready', 'outside']),
  startedAt: timestampSchema.nullable(),
  endsAt: timestampSchema.nullable(),
})

export const gameStateSchema = z.object({
  serverNow: timestampSchema,
  game: z.object({
    id: z.string().uuid(),
    code: z.string().length(6),
    mode: z.enum(GAME_MODES),
    phase: z.enum(GAME_PHASES),
    centerLat: z.number(),
    centerLng: z.number(),
    radiusM: z.number(),
    jailLat: z.number(),
    jailLng: z.number(),
    jailRadiusM: z.number(),
    hunterCount: z.number(),
    maxPlayers: z.number(),
    headStartSeconds: z.number(),
    durationSeconds: z.number(),
    pingIntervalSeconds: z.number(),
    pingRadiusM: z.number(),
    jailbreakEnabled: z.boolean(),
    jailbreakHoldSeconds: z.number(),
    boundaryGraceSeconds: z.number(),
    phaseEndsAt: timestampSchema.nullable(),
    nextPingAt: timestampSchema.nullable(),
    remainingMs: z.number(),
    pingRemainingMs: z.number(),
    timerFrozen: z.boolean(),
    pingCycle: z.number(),
    winner: z.enum(['hunters', 'runners']).nullable(),
    pausedByNickname: z.string().nullable(),
    pauseReason: z.string().nullable(),
    startedAt: timestampSchema.nullable(),
    finishedAt: timestampSchema.nullable(),
    rematchCode: z.string().nullable(),
    version: z.number(),
    powerupsEnabled: z.boolean().optional(),
    pingStart: z.enum(PING_STARTS).optional(),
    pingStartMinutes: z.number().optional(),
    pingStartCaptures: z.number().optional(),
    revealsOpen: z.boolean().optional(),
    powerupUsesMax: z.number().optional(),
    powerupCollectRadiusM: z.number().optional(),
  }),
  me: z.object({
    memberId: z.string().uuid(),
    nickname: z.string(),
    avatar: z.string(),
    role: z.enum(ROLES),
    isHost: z.boolean(),
    status: z.enum(PLAYER_STATUSES),
    locationReady: z.boolean(),
    backgroundReady: z.boolean(),
    proximity: z.enum(PROXIMITY),
    outsideBoundary: z.boolean(),
    outsideForSeconds: z.number(),
    graceRemainingSeconds: z.number(),
    locationAgeSeconds: z.number().nullable(),
    accuracyM: z.number().nullable(),
    myLat: z.number().nullable(),
    myLng: z.number().nullable(),
    tagCooldownSeconds: z.number(),
    jailbreak: jailbreakSchema,
  }),
  members: z.array(memberSchema),
  reveals: z.array(revealSchema),
  teammates: z.array(teammateSchema),
  tagTargets: z.array(tagTargetSchema),
  pendingTags: z.array(pendingTagSchema),
  refereeLocations: z.array(teammateSchema),
  tracks: z.array(trackSchema).optional(),
  joinRequests: z.array(joinRequestSchema),
  events: z.array(gameEventSchema),
  inventory: z
    .object({
      kind: z.enum(POWERUPS).nullable(),
      usesSpent: z.number(),
      usesMax: z.number(),
    })
    .optional(),
  pickups: z
    .array(
      z.object({
        id: z.string().uuid(),
        kind: z.enum(POWERUPS),
        latitude: z.number(),
        longitude: z.number(),
        radiusM: z.number(),
        expiresAt: timestampSchema,
        remainingMs: z.number(),
      }),
    )
    .optional(),
  recon: z
    .array(
      z.object({
        nickname: z.string(),
        lat: z.number(),
        lng: z.number(),
        radiusM: z.number(),
      }),
    )
    .nullable()
    .optional(),
  stats: z.object({
    confirmedTags: z.number(),
    successfulJailbreaks: z.number(),
    survivingRunners: z.number(),
    jailedRunners: z.number(),
    hunters: z.number(),
    durationSeconds: z.number(),
    personalTags: z.number(),
    personalJailbreaks: z.number(),
  }),
})

export const pendingJoinSchema = z.object({
  pending: z.literal(true),
  code: z.string(),
  message: z.string(),
})

export const myGameSchema = z.object({
  code: z.string(),
  phase: z.enum(GAME_PHASES),
  mode: z.enum(GAME_MODES),
  nickname: z.string(),
  role: z.enum(ROLES),
  createdAt: timestampSchema,
})

export type GameState = z.infer<typeof gameStateSchema>
export type Member = z.infer<typeof memberSchema>
export type Reveal = z.infer<typeof revealSchema>
export type Teammate = z.infer<typeof teammateSchema>
export type Track = z.infer<typeof trackSchema>
export type PendingTag = z.infer<typeof pendingTagSchema>
export type GamePhase = (typeof GAME_PHASES)[number]
export type PlayerRole = (typeof ROLES)[number]
export type Proximity = (typeof PROXIMITY)[number]
export type AvatarId = (typeof AVATARS)[number]
export type PowerUpKind = (typeof POWERUPS)[number]
export type PingStart = (typeof PING_STARTS)[number]

export type LatLng = { latitude: number; longitude: number }
