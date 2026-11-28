import { readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'

const env = Object.fromEntries(
  readFileSync(new URL('../../.env', import.meta.url), 'utf8')
    .split('\n')
    .filter((line) => line && !line.startsWith('#') && line.includes('='))
    .map((line) => {
      const index = line.indexOf('=')
      return [line.slice(0, index).trim(), line.slice(index + 1).trim()]
    }),
)
const url = env.EXPO_PUBLIC_SUPABASE_URL
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY
const CENTER = { lat: 41.8826, lng: -87.6233 }
const CLOSE = { lat: 41.88262, lng: -87.6233 }
const JAIL = { lat: 41.88278, lng: -87.6233 }
const SITE = { lat: 41.8821, lng: -87.6233 }
const rooms = []

function record(name, pass, evidence) {
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}
function client() {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}
async function signIn() {
  const supabase = client()
  const { error } = await supabase.auth.signInAnonymously()
  if (error) throw new Error(error.message)
  return supabase
}
async function rpc(supabase, fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  return { data, error: error ? error.message.split('\n')[0] : null }
}
async function locate(supabase, code, point) {
  return rpc(supabase, 'update_location', {
    p_code: code,
    p_lat: point.lat,
    p_lng: point.lng,
    p_accuracy: 8,
    p_recorded_at: new Date().toISOString(),
  })
}
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

async function room(host, { powerups }) {
  const created = await rpc(host, 'create_game', {
    p_nickname: 'TagHost', p_avatar: 'wolf', p_mode: 'classic', p_role: 'hunter',
    p_center_lat: CENTER.lat, p_center_lng: CENTER.lng, p_radius_m: 400,
    p_jail_lat: JAIL.lat, p_jail_lng: JAIL.lng, p_hunter_count: 1, p_max_players: 6,
    p_head_start_seconds: 0, p_duration_seconds: 600, p_ping_interval_seconds: 90,
    p_ping_radius_m: 35, p_jailbreak_enabled: true, p_jailbreak_hold_seconds: 5, p_agree: true,
  })
  if (created.error) throw new Error(created.error)
  rooms.push({ host, code: created.data.game.code })
  if (powerups) {
    const configured = await rpc(host, 'configure_match_options', {
      p_code: created.data.game.code, p_powerups_enabled: true,
      p_sites: [{ lat: SITE.lat, lng: SITE.lng, safe: 'true' }],
      p_ping_start: 'default', p_ping_start_minutes: 3, p_ping_start_captures: 1,
      p_first_after_seconds: 180, p_check_seconds: 60, p_spawn_percent: 40,
      p_min_gap_seconds: 90, p_max_on_map: 3, p_ttl_seconds: 120,
      p_collect_radius_m: 15, p_max_uses: 3,
    })
    if (configured.error) throw new Error(configured.error)
  }
  return created.data.game.code
}

async function main() {
  const host = await signIn()
  const runner = await signIn()
  const other = await signIn()

  const code = await room(host, { powerups: false })
  const first = await rpc(runner, 'join_game', { p_code: code, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  const second = await rpc(other, 'join_game', { p_code: code, p_nickname: 'TagOther', p_avatar: 'hawk', p_agree: true })
  await rpc(host, 'start_game', { p_code: code })
  await locate(host, code, CLOSE)
  await locate(runner, code, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  await locate(other, code, { lat: CLOSE.lat + 0.00003, lng: CLOSE.lng })
  const view = await rpc(host, 'get_game_state', { p_code: code })
  const names = (view.data.tagTargets ?? []).map((item) => item.nickname).sort()
  record('both nearby runners are selectable', names.join(',') === 'TagOther,TagRunner', names.join(',') || 'none')

  const events = []
  const channel = runner.channel(`follow-${code}`)
  channel.on('postgres_changes', { event: '*', schema: 'public', table: 'tag_requests' }, (payload) => events.push(`tag:${payload.eventType}`))
  channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_events' }, () => events.push('event'))
  channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games' }, () => events.push('game'))
  await new Promise((resolve) => channel.subscribe((status) => { if (status === 'SUBSCRIBED' || status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') resolve(status) }))
  const requested = await rpc(host, 'request_tag', { p_code: code, p_runner_id: first.data.me.memberId, p_key: 'follow-pending-0001' })
  await sleep(6000)
  record('realtime delivered the tag or a game event', events.length > 0, events.join(',') || 'no events in 6s')
  const blocked = await rpc(host, 'request_tag', { p_code: code, p_runner_id: second.data.me.memberId, p_key: 'follow-pending-0002' })
  record(
    'a second runner cannot be tagged while one answer is pending',
    /waiting/i.test(blocked.error ?? '') && (requested.data.pendingTags ?? []).length === 1,
    blocked.error ? blocked.error.replace(/^(Postgres|PostgREST|ERROR|P0001):\s*/i, '') : `pending=${requested.data.pendingTags.length}`,
  )
  await runner.removeChannel(channel)
  await rpc(host, 'end_game', { p_code: code })

  const powered = await room(host, { powerups: true })
  const poweredJoin = await rpc(runner, 'join_game', { p_code: powered, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  await rpc(other, 'join_game', { p_code: powered, p_nickname: 'TagOther', p_avatar: 'hawk', p_agree: true })
  const enabled = await rpc(host, 'get_game_state', { p_code: powered })
  await rpc(host, 'start_game', { p_code: powered })
  await locate(host, powered, CLOSE)
  await locate(runner, powered, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const poweredTag = await rpc(host, 'request_tag', { p_code: powered, p_runner_id: poweredJoin.data.me.memberId, p_key: 'follow-power-0001' })
  const seen = await rpc(runner, 'get_game_state', { p_code: powered })
  record(
    'tagging works with power-ups enabled',
    enabled.data.game.powerupsEnabled === true && !poweredTag.error && seen.data.pendingTags.length === 1,
    poweredTag.error ?? `powerups=${enabled.data.game.powerupsEnabled} pending=${seen.data.pendingTags.length}`,
  )
  const tag = seen.data.pendingTags[0]
  const expiresIn = Date.parse(tag.expiresAt) - Date.now()
  await sleep(Math.max(0, expiresIn + 1500))
  const expired = await rpc(runner, 'respond_tag', { p_code: powered, p_tag_id: tag.id, p_decision: 'accept' })
  record('expired tag is rejected', /expired|already/i.test(expired.error ?? ''), (expired.error ?? 'no error').split('\n')[0])
  await rpc(host, 'end_game', { p_code: powered })
}

main().catch((error) => {
  record('follow-up crashed', false, error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}).finally(async () => {
  for (const room of rooms) await rpc(room.host, 'end_game', { p_code: room.code }).catch(() => undefined)
})
