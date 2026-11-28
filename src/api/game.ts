import { gameStateSchema, myGameSchema, pendingJoinSchema, type GameState, type PingStart } from '@/domain'
import { getSupabase } from '@/lib/supabase'
import { z } from 'zod'

export class GameError extends Error {}

function cleanMessage(message: string) {
  const line = message.split('\n')[0] ?? message
  return line.replace(/^(Postgres|PostgREST|ERROR|P0001):\s*/gi, '').replace(/^.*?:\s(?=[A-Z])/, '')
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { data, error } = await getSupabase().rpc(name, args)
  if (error) throw new GameError(cleanMessage(error.message))
  return data
}

function asState(data: unknown): GameState {
  const parsed = gameStateSchema.safeParse(data)
  if (!parsed.success) {
    throw new GameError('The server response did not match this version of HUNT.')
  }
  return parsed.data
}

export type CreateGameInput = {
  nickname: string
  avatar: string
  mode: 'classic' | 'infection'
  role: 'hunter' | 'runner' | 'referee'
  centerLat: number
  centerLng: number
  radiusM: number
  jailLat: number
  jailLng: number
  hunterCount: number
  maxPlayers: number
  headStartSeconds: number
  durationSeconds: number
  pingIntervalSeconds: number
  pingRadiusM: number
  jailbreakEnabled: boolean
  jailbreakHoldSeconds: number
}

export async function createGame(input: CreateGameInput) {
  return asState(
    await rpc('create_game', {
      p_nickname: input.nickname,
      p_avatar: input.avatar,
      p_mode: input.mode,
      p_role: input.role,
      p_center_lat: input.centerLat,
      p_center_lng: input.centerLng,
      p_radius_m: input.radiusM,
      p_jail_lat: input.jailLat,
      p_jail_lng: input.jailLng,
      p_hunter_count: input.hunterCount,
      p_max_players: input.maxPlayers,
      p_head_start_seconds: input.headStartSeconds,
      p_duration_seconds: input.durationSeconds,
      p_ping_interval_seconds: input.pingIntervalSeconds,
      p_ping_radius_m: input.pingRadiusM,
      p_jailbreak_enabled: input.jailbreakEnabled,
      p_jailbreak_hold_seconds: input.jailbreakHoldSeconds,
      p_agree: true,
    }),
  )
}

export async function joinGame(code: string, nickname: string, avatar: string) {
  const data = await rpc('join_game', {
    p_code: code,
    p_nickname: nickname,
    p_avatar: avatar,
    p_agree: true,
  })
  const pending = pendingJoinSchema.safeParse(data)
  if (pending.success) return pending.data
  const rejected = z.object({ rejected: z.literal(true), code: z.string(), message: z.string() }).safeParse(data)
  if (rejected.success) throw new GameError(rejected.data.message)
  return asState(data)
}

export async function cancelJoinRequest(code: string) {
  await rpc('cancel_join_request', { p_code: code })
}

export async function approveJoin(code: string, requestId: string) {
  return asState(await rpc('approve_join', { p_code: code, p_request_id: requestId }))
}

export async function rejectJoin(code: string, requestId: string) {
  return asState(await rpc('reject_join', { p_code: code, p_request_id: requestId }))
}

export async function updateSettings(code: string, input: Omit<CreateGameInput, 'nickname' | 'avatar' | 'role'>) {
  return asState(
    await rpc('update_settings', {
      p_code: code,
      p_mode: input.mode,
      p_center_lat: input.centerLat,
      p_center_lng: input.centerLng,
      p_radius_m: input.radiusM,
      p_jail_lat: input.jailLat,
      p_jail_lng: input.jailLng,
      p_hunter_count: input.hunterCount,
      p_max_players: input.maxPlayers,
      p_head_start_seconds: input.headStartSeconds,
      p_duration_seconds: input.durationSeconds,
      p_ping_interval_seconds: input.pingIntervalSeconds,
      p_ping_radius_m: input.pingRadiusM,
      p_jailbreak_enabled: input.jailbreakEnabled,
      p_jailbreak_hold_seconds: input.jailbreakHoldSeconds,
    }),
  )
}

export async function setMemberRole(code: string, memberId: string, role: 'hunter' | 'runner' | 'referee') {
  return asState(await rpc('set_member_role', { p_code: code, p_member_id: memberId, p_role: role }))
}

export async function randomizeHunters(code: string) {
  return asState(await rpc('randomize_hunters', { p_code: code }))
}

export async function removeMember(code: string, memberId: string) {
  return asState(await rpc('remove_member', { p_code: code, p_member_id: memberId }))
}

export async function transferHost(code: string, memberId: string) {
  return asState(await rpc('transfer_host', { p_code: code, p_member_id: memberId }))
}

export async function startGame(code: string) {
  return asState(await rpc('start_game', { p_code: code }))
}

export async function pauseGame(code: string, reason = 'safety') {
  return asState(await rpc('pause_game', { p_code: code, p_reason: reason }))
}

export async function resumeGame(code: string) {
  return asState(await rpc('resume_game', { p_code: code }))
}

export async function leaveGame(code: string) {
  await rpc('leave_game', { p_code: code })
}

export async function endGame(code: string) {
  return asState(await rpc('end_game', { p_code: code }))
}

export async function updateLocation(code: string, latitude: number, longitude: number, accuracy: number, recordedAt: string) {
  return rpc('update_location', {
    p_code: code,
    p_lat: latitude,
    p_lng: longitude,
    p_accuracy: accuracy,
    p_recorded_at: recordedAt,
  })
}

export async function joinRequestStatus(code: string) {
  const data = await rpc('join_status', { p_code: code })
  const parsed = z
    .object({
      status: z.enum(['pending', 'approved', 'rejected', 'none']),
      code: z.string(),
      message: z.string().nullable().optional(),
    })
    .safeParse(data)
  if (!parsed.success) throw new GameError('Could not check the join request')
  return parsed.data
}

export async function setPresence(code: string, background: boolean) {
  return asState(await rpc('set_presence', { p_code: code, p_background: background }))
}

export async function requestTag(code: string, runnerId: string, key: string) {
  return asState(await rpc('request_tag', { p_code: code, p_runner_id: runnerId, p_key: key }))
}

export async function respondTag(code: string, tagId: string, decision: 'accept' | 'dispute') {
  return asState(await rpc('respond_tag', { p_code: code, p_tag_id: tagId, p_decision: decision }))
}

export async function resolveTag(code: string, tagId: string, decision: 'confirm' | 'reject') {
  return asState(await rpc('resolve_tag', { p_code: code, p_tag_id: tagId, p_decision: decision }))
}

export async function startJailbreak(code: string) {
  return asState(await rpc('start_jailbreak', { p_code: code }))
}

export async function cancelJailbreak(code: string) {
  return asState(await rpc('cancel_jailbreak', { p_code: code }))
}

export async function getGameState(code: string) {
  return asState(await rpc('get_game_state', { p_code: code }))
}

export async function listMyGames() {
  const data = await rpc('list_my_games', {})
  return z.array(myGameSchema).parse(data)
}

export type MatchOptions = {
  powerupsEnabled: boolean
  sites: { lat: number; lng: number; safe: true }[]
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
}

export async function configureMatchOptions(code: string, options: MatchOptions) {
  return asState(
    await rpc('configure_match_options', {
      p_code: code,
      p_powerups_enabled: options.powerupsEnabled,
      p_sites: options.sites,
      p_ping_start: options.pingStart,
      p_ping_start_minutes: options.pingStartMinutes,
      p_ping_start_captures: options.pingStartCaptures,
      p_first_after_seconds: options.firstAfterSeconds,
      p_check_seconds: options.checkSeconds,
      p_spawn_percent: options.spawnPercent,
      p_min_gap_seconds: options.minGapSeconds,
      p_max_on_map: options.maxOnMap,
      p_ttl_seconds: options.ttlSeconds,
      p_collect_radius_m: options.collectRadiusM,
      p_max_uses: options.maxUses,
    }),
  )
}

export async function collectPowerup(code: string, pickupId: string, key: string) {
  return asState(await rpc('collect_powerup', { p_code: code, p_pickup_id: pickupId, p_key: key }))
}

export async function activatePowerup(code: string, key: string) {
  return asState(await rpc('activate_powerup', { p_code: code, p_key: key }))
}

export async function createRematch(code: string) {
  return asState(await rpc('create_rematch', { p_code: code }))
}

export async function registerPushToken(token: string, platform: 'ios' | 'android') {
  await rpc('register_push_token', { p_token: token, p_platform: platform })
}
