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

const url = env.EXPO_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL
const key = env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY || env.EXPO_PUBLIC_SUPABASE_ANON_KEY
if (!url || !key) {
  console.error('FAIL  env  Supabase URL or publishable key is missing')
  process.exit(1)
}

const CENTER = { lat: 41.8826, lng: -87.6233 }
const CLOSE = { lat: 41.88262, lng: -87.6233 }
const JAIL = { lat: 41.88278, lng: -87.6233 }
const FAR = { lat: 41.886, lng: -87.6233 }

const results = []
const rooms = []

function record(name, pass, evidence) {
  results.push({ name, pass, evidence })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}

function client() {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

async function signIn(name) {
  const supabase = client()
  const { data, error } = await supabase.auth.signInAnonymously()
  if (error || !data.user) throw new Error(`${name} sign-in: ${error?.message ?? 'no user'}`)
  return supabase
}

async function rpc(supabase, fn, args) {
  const started = Date.now()
  const { data, error } = await supabase.rpc(fn, args)
  return { data, error: error ? error.message.split('\n')[0] : null, ms: Date.now() - started }
}

function message(error) {
  return String(error ?? '').replace(/^(Postgres|PostgREST|ERROR|P0001):\s*/gi, '')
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

async function state(supabase, code) {
  const result = await rpc(supabase, 'get_game_state', { p_code: code })
  if (result.error) throw new Error(result.error)
  return result.data
}

async function createRoom(host, { mode, powerups }) {
  const created = await rpc(host, 'create_game', {
    p_nickname: 'TagHost',
    p_avatar: 'wolf',
    p_mode: mode,
    p_role: 'hunter',
    p_center_lat: CENTER.lat,
    p_center_lng: CENTER.lng,
    p_radius_m: 400,
    p_jail_lat: JAIL.lat,
    p_jail_lng: JAIL.lng,
    p_hunter_count: 1,
    p_max_players: 6,
    p_head_start_seconds: 0,
    p_duration_seconds: 600,
    p_ping_interval_seconds: 90,
    p_ping_radius_m: 35,
    p_jailbreak_enabled: mode === 'classic',
    p_jailbreak_hold_seconds: 5,
    p_agree: true,
  })
  if (created.error) throw new Error(created.error)
  const code = created.data.game.code
  rooms.push({ host, code })
  if (powerups) {
    const configured = await rpc(host, 'configure_match_options', {
      p_code: code,
      p_powerups_enabled: true,
      p_sites: [{ lat: JAIL.lat, lng: JAIL.lng, safe: 'true' }],
      p_ping_start: 'default',
      p_ping_start_minutes: 3,
      p_ping_start_captures: 1,
      p_first_after_seconds: 180,
      p_check_seconds: 60,
      p_spawn_percent: 40,
      p_min_gap_seconds: 90,
      p_max_on_map: 3,
      p_ttl_seconds: 120,
      p_collect_radius_m: 15,
      p_max_uses: 3,
    })
    if (configured.error) throw new Error(configured.error)
  }
  return created.data
}

async function endAll() {
  for (const room of rooms) {
    await rpc(room.host, 'end_game', { p_code: room.code }).catch(() => undefined)
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function main() {
  const host = await signIn('host')
  const runner = await signIn('runner')
  const rescuer = await signIn('rescuer')
  record('three anonymous sessions', true, 'host, runner, and rescuer each received a user id')

  const probe = await rpc(host, 'configure_match_options', {
    p_code: 'ZZZZZZ',
    p_powerups_enabled: false,
    p_sites: [],
    p_ping_start: 'default',
    p_ping_start_minutes: 3,
    p_ping_start_captures: 1,
    p_first_after_seconds: 180,
    p_check_seconds: 60,
    p_spawn_percent: 40,
    p_min_gap_seconds: 90,
    p_max_on_map: 3,
    p_ttl_seconds: 120,
    p_collect_radius_m: 15,
    p_max_uses: 3,
  })
  const migration = !/could not find the function|schema cache|404/i.test(probe.error ?? '')
  record(
    'migration 0006 present',
    migration,
    migration ? `configure_match_options exists (${message(probe.error) || 'callable'})` : message(probe.error),
  )

  const classic = await createRoom(host, { mode: 'classic', powerups: false })
  const code = classic.game.code
  const joined = await rpc(runner, 'join_game', { p_code: code, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  const third = await rpc(rescuer, 'join_game', { p_code: code, p_nickname: 'TagRescue', p_avatar: 'hawk', p_agree: true })
  if (joined.error || third.error) throw new Error(joined.error || third.error)
  const runnerId = joined.data.me.memberId
  await rpc(host, 'start_game', { p_code: code })

  await locate(host, code, CLOSE)
  await locate(runner, code, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const hunterView = await state(host, code)
  const target = (hunterView.tagTargets ?? []).find((item) => item.memberId === runnerId)
  const leaked = JSON.stringify(hunterView.tagTargets ?? []).match(/lat|lng|latitude|longitude/i)
  record(
    'tagTargets lists the nearby runner',
    Boolean(target) && !leaked,
    target ? `${target.nickname} band=${target.band} keys=${Object.keys(target).join(',')}` : `targets=${(hunterView.tagTargets ?? []).length}`,
  )

  await locate(runner, code, FAR)
  await locate(host, code, CLOSE)
  const distant = await rpc(host, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: 'live-distant-0001' })
  record('distant tag rejected', /too far/i.test(distant.error ?? ''), message(distant.error) || 'no error')

  await locate(runner, code, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  await locate(host, code, CLOSE)
  const outsider = await rpc(rescuer, 'request_tag', { p_code: 'AAAAAA', p_runner_id: runnerId, p_key: 'live-outsider-01' })
  record('unknown room rejected', Boolean(outsider.error), message(outsider.error) || 'no error')
  const runnerTags = await rpc(runner, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: 'live-runner-0001' })
  record('runner cannot request a tag', /hunter/i.test(runnerTags.error ?? ''), message(runnerTags.error) || 'no error')

  let realtimeMs = null
  const channel = runner.channel(`tag-audit-${code}`)
  const realtime = new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), 8000)
    channel.on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tag_requests' }, () => {
      realtimeMs = Date.now()
      clearTimeout(timer)
      resolve(true)
    })
  })
  await new Promise((resolve, reject) => {
    channel.subscribe((status, error) => {
      if (status === 'SUBSCRIBED') resolve()
      if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') reject(error ?? new Error(status))
    })
  }).catch((error) => {
    record('realtime subscribe', false, error instanceof Error ? error.message : String(error))
  })

  const sentAt = Date.now()
  const requested = await rpc(host, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: 'live-classic-0001' })
  record('request_tag RPC', !requested.error && requested.data?.pendingTags?.[0]?.runnerNickname === 'TagRunner', requested.error ? message(requested.error) : `${requested.ms}ms pending=${requested.data.pendingTags.length}`)
  const runnerImmediate = await state(runner, code)
  const incoming = runnerImmediate.pendingTags.find((tag) => tag.runnerMemberId === runnerId && tag.status === 'pending')
  record(
    'runner state contains the tag without a second hunter write',
    Boolean(incoming),
    incoming ? `tag ${incoming.id.slice(0, 8)} from ${incoming.hunterNickname}` : 'no pending tag',
  )
  const realtimeHit = await realtime
  record(
    'realtime tag insert',
    realtimeHit,
    realtimeHit ? `${realtimeMs - sentAt}ms after request_tag` : 'no INSERT event within 8s; polling still returned the tag',
  )
  await runner.removeChannel(channel)

  const duplicate = await rpc(host, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: 'live-classic-0001' })
  record('duplicate idempotency key is ignored', !duplicate.error && duplicate.data.pendingTags.length === 1, duplicate.error ? message(duplicate.error) : `pending=${duplicate.data.pendingTags.length}`)
  const second = await rpc(host, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: 'live-classic-0002' })
  record('second pending tag rejected', /waiting/i.test(second.error ?? ''), message(second.error) || 'no error')

  const accepted = await rpc(runner, 'respond_tag', { p_code: code, p_tag_id: incoming.id, p_decision: 'accept' })
  const hostAfter = await state(host, code)
  const jailed = hostAfter.members.find((member) => member.nickname === 'TagRunner')
  record(
    'classic confirm sends the runner to jail on every client read',
    !accepted.error && accepted.data.me.status === 'jailed' && jailed?.status === 'jailed',
    `runner=${accepted.data?.me?.status ?? message(accepted.error)} hostSees=${jailed?.status}`,
  )

  await locate(rescuer, code, JAIL)
  const startedBreak = await rpc(rescuer, 'start_jailbreak', { p_code: code })
  record('jailbreak starts inside the jail', !startedBreak.error && startedBreak.data.me.jailbreak.reason === 'holding', startedBreak.error ? message(startedBreak.error) : startedBreak.data.me.jailbreak.reason)
  await sleep(5200)
  await locate(rescuer, code, JAIL)
  const freed = await state(host, code)
  const rescued = freed.members.find((member) => member.nickname === 'TagRunner')
  record(
    'jailbreak releases the jailed runner',
    rescued?.status === 'active' && freed.stats.successfulJailbreaks >= 1,
    `status=${rescued?.status} jailbreaks=${freed.stats.successfulJailbreaks}`,
  )
  await rpc(host, 'end_game', { p_code: code })

  const disputeRoom = await createRoom(host, { mode: 'classic', powerups: false })
  const disputeCode = disputeRoom.game.code
  const disputeJoin = await rpc(runner, 'join_game', { p_code: disputeCode, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  await rpc(rescuer, 'join_game', { p_code: disputeCode, p_nickname: 'TagRescue', p_avatar: 'hawk', p_agree: true })
  const refereeId = (await state(rescuer, disputeCode)).me.memberId
  const roleSet = await rpc(host, 'set_member_role', { p_code: disputeCode, p_member_id: refereeId, p_role: 'referee' })
  if (roleSet.error) throw new Error(roleSet.error)
  await rpc(host, 'start_game', { p_code: disputeCode })
  await locate(host, disputeCode, CLOSE)
  await locate(runner, disputeCode, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const disputeRequest = await rpc(host, 'request_tag', {
    p_code: disputeCode,
    p_runner_id: disputeJoin.data.me.memberId,
    p_key: 'live-dispute-0001',
  })
  const disputeTag = disputeRequest.data?.pendingTags?.[0]
  const disputed = await rpc(runner, 'respond_tag', { p_code: disputeCode, p_tag_id: disputeTag?.id, p_decision: 'dispute' })
  const hostDispute = await state(host, disputeCode)
  record(
    'disputed tag is visible to the host',
    hostDispute.pendingTags.some((tag) => tag.status === 'disputed'),
    disputed.error ? message(disputed.error) : hostDispute.pendingTags.map((tag) => tag.status).join(','),
  )
  const rejected = await rpc(host, 'resolve_tag', { p_code: disputeCode, p_tag_id: disputeTag.id, p_decision: 'reject' })
  const afterReject = await state(runner, disputeCode)
  record(
    'host reject leaves the runner free',
    !rejected.error && afterReject.me.status === 'active' && afterReject.pendingTags.length === 0,
    rejected.error ? message(rejected.error) : `status=${afterReject.me.status}`,
  )
  await sleep(16000)
  await locate(host, disputeCode, CLOSE)
  await locate(runner, disputeCode, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const again = await rpc(host, 'request_tag', { p_code: disputeCode, p_runner_id: disputeJoin.data.me.memberId, p_key: 'live-dispute-0002' })
  const againId = again.data?.pendingTags?.[0]?.id
  await rpc(runner, 'respond_tag', { p_code: disputeCode, p_tag_id: againId, p_decision: 'dispute' })
  const confirmed = await rpc(host, 'resolve_tag', { p_code: disputeCode, p_tag_id: againId, p_decision: 'confirm' })
  record(
    'host confirm captures the disputed runner',
    !confirmed.error && (await state(runner, disputeCode)).me.status === 'jailed',
    confirmed.error ? message(confirmed.error) : 'jailed',
  )
  await rpc(host, 'end_game', { p_code: disputeCode })

  const infection = await createRoom(host, { mode: 'infection', powerups: false })
  const infectionCode = infection.game.code
  const infectedJoin = await rpc(runner, 'join_game', { p_code: infectionCode, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  await rpc(host, 'start_game', { p_code: infectionCode })
  await locate(host, infectionCode, CLOSE)
  await locate(runner, infectionCode, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const infectRequest = await rpc(host, 'request_tag', {
    p_code: infectionCode,
    p_runner_id: infectedJoin.data.me.memberId,
    p_key: 'live-infect-0001',
  })
  const infectId = infectRequest.data?.pendingTags?.[0]?.id
  const infect = await rpc(runner, 'respond_tag', { p_code: infectionCode, p_tag_id: infectId, p_decision: 'accept' })
  record(
    'infection confirm turns the runner into a hunter',
    !infect.error && infect.data.me.role === 'hunter',
    infect.error ? message(infect.error) : `role=${infect.data.me.role} phase=${infect.data.game.phase}`,
  )
  await rpc(host, 'end_game', { p_code: infectionCode })

  if (migration) {
    const boosted = await createRoom(host, { mode: 'classic', powerups: true })
    const boostedCode = boosted.game.code
    const boostedJoin = await rpc(runner, 'join_game', { p_code: boostedCode, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
    await rpc(rescuer, 'join_game', { p_code: boostedCode, p_nickname: 'TagRescue', p_avatar: 'hawk', p_agree: true })
    const boostedState = await state(host, boostedCode)
    await rpc(host, 'start_game', { p_code: boostedCode })
    await locate(host, boostedCode, CLOSE)
    await locate(runner, boostedCode, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
    const boostedTag = await rpc(host, 'request_tag', {
      p_code: boostedCode,
      p_runner_id: boostedJoin.data.me.memberId,
      p_key: 'live-power-0001',
    })
    record(
      'tagging works with power-ups enabled',
      boostedState.game.powerupsEnabled === true && !boostedTag.error,
      boostedTag.error ? message(boostedTag.error) : `powerups=${boostedState.game.powerupsEnabled}`,
    )
    await rpc(host, 'end_game', { p_code: boostedCode })
  } else {
    record('tagging works with power-ups enabled', false, '0006 is not on the live database, so this path could not run')
  }

  const expire = await createRoom(host, { mode: 'classic', powerups: false })
  const expireCode = expire.game.code
  const expireJoin = await rpc(runner, 'join_game', { p_code: expireCode, p_nickname: 'TagRunner', p_avatar: 'fox', p_agree: true })
  await rpc(rescuer, 'join_game', { p_code: expireCode, p_nickname: 'TagRescue', p_avatar: 'hawk', p_agree: true })
  await rpc(host, 'start_game', { p_code: expireCode })
  await locate(host, expireCode, CLOSE)
  await locate(runner, expireCode, { lat: CLOSE.lat + 0.00002, lng: CLOSE.lng })
  const aging = await rpc(host, 'request_tag', { p_code: expireCode, p_runner_id: expireJoin.data.me.memberId, p_key: 'live-expire-0001' })
  const agingId = aging.data?.pendingTags?.[0]?.id
  const expiresAt = aging.data?.pendingTags?.[0]?.expiresAt
  const wait = Math.max(0, Date.parse(expiresAt) - Date.now() + 1500)
  record('tag expiry is scheduled', Boolean(expiresAt), expiresAt ? `expires in ${Math.round(wait / 1000)}s` : 'no expiry')
  await sleep(wait)
  const expired = await rpc(runner, 'respond_tag', { p_code: expireCode, p_tag_id: agingId, p_decision: 'accept' })
  record('expired tag is rejected', /expired|already/i.test(expired.error ?? ''), message(expired.error) || 'no error')
  await rpc(host, 'end_game', { p_code: expireCode })
}

main()
  .catch((error) => {
    record('audit crashed', false, error instanceof Error ? error.message : String(error))
  })
  .finally(async () => {
    await endAll()
    const failed = results.filter((item) => !item.pass).length
    console.log(`SUMMARY  ${results.length - failed} pass, ${failed} fail`)
    process.exit(failed ? 1 : 0)
  })
