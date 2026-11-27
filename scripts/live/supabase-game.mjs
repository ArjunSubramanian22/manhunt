/**
 * Live Supabase checks: room create/join, cross-player sync, a 30-player load,
 * GPS privacy, and cross-room isolation.
 *
 * Uses anonymous sign-in. Supabase's default limit is 30 new anonymous users
 * per hour per IP. This script spends that budget. It does not delete users.
 * It ends the games it creates.
 *
 *   node scripts/live/supabase-game.mjs
 *   PLAYERS=30 node scripts/live/supabase-game.mjs
 */
import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createClient } from '@supabase/supabase-js'
import { loadProjectEnv } from '../load-env.mjs'
import { publicSupabaseKey } from '../../src/lib/supabase-key.ts'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const { env } = loadProjectEnv(root)
const url = (env.EXPO_PUBLIC_SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '').trim()
const key = publicSupabaseKey(
  env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
  env.EXPO_PUBLIC_SUPABASE_ANON_KEY,
  env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
)
const players = Math.min(50, Math.max(2, Number(process.env.PLAYERS || 30)))
const huntersWanted = Math.min(5, players - 1)
const avatars = ['wolf', 'fox', 'hawk', 'lynx', 'bear', 'owl', 'viper', 'stag', 'pike', 'crow', 'moth', 'bison']
const center = { lat: 30.2672, lng: -97.7431 }

const checks = []
const notes = []
let code = ''
let gameId = ''

function check(name, pass, detail) {
  checks.push({ name, pass: Boolean(pass), detail: String(detail) })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${detail}`)
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

function haversine(lat1, lng1, lat2, lng2) {
  const radius = 6371000
  const p1 = (lat1 * Math.PI) / 180
  const p2 = (lat2 * Math.PI) / 180
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dLng / 2) ** 2
  return 2 * radius * Math.asin(Math.sqrt(a))
}

function offset(northM, eastM) {
  const lat = center.lat + northM / 111320
  const lng = center.lng + eastM / (111320 * Math.cos((center.lat * Math.PI) / 180))
  return { lat, lng }
}

function client() {
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  })
}

async function rpc(supabase, name, args) {
  const started = performance.now()
  const { data, error } = await supabase.rpc(name, args)
  return { data, error, ms: performance.now() - started }
}

function messageOf(error) {
  return String(error?.message || error || 'unknown error').split('\n')[0]
}

async function signIn(index) {
  const supabase = client()
  const started = performance.now()
  const { data, error } = await supabase.auth.signInAnonymously()
  return {
    index,
    supabase,
    userId: data.user?.id ?? null,
    error: error ? messageOf(error) : null,
    ms: performance.now() - started,
  }
}

async function pool(count, limit, worker) {
  const results = new Array(count)
  let next = 0
  async function run() {
    while (next < count) {
      const index = next
      next += 1
      results[index] = await worker(index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, count) }, () => run()))
  return results
}

function createArgs(role) {
  return {
    p_nickname: role === 'hunter' ? 'Host' : 'Runner',
    p_avatar: 'wolf',
    p_mode: 'classic',
    p_role: role,
    p_center_lat: center.lat,
    p_center_lng: center.lng,
    p_radius_m: 400,
    p_jail_lat: center.lat,
    p_jail_lng: center.lng,
    p_hunter_count: huntersWanted,
    p_max_players: players,
    p_head_start_seconds: 0,
    p_duration_seconds: 300,
    p_ping_interval_seconds: 30,
    p_ping_radius_m: 35,
    p_jailbreak_enabled: true,
    p_jailbreak_hold_seconds: 5,
    p_agree: true,
  }
}

if (!url || !key) {
  console.error('Missing EXPO_PUBLIC_SUPABASE_URL or the publishable key.')
  process.exit(1)
}

console.log(`Live target: ${new URL(url).host}`)
console.log(`Players requested: ${players}. Hunters: ${huntersWanted}.`)

const signed = await pool(players, 6, async (index) => {
  const attempt = await signIn(index)
  if (!attempt.error) return attempt
  if (!/rate limit|too many|429/i.test(attempt.error)) return attempt
  await new Promise((resolve) => setTimeout(resolve, 400))
  const retry = await signIn(index)
  return retry.error ? attempt : retry
})

const sessions = signed.filter((item) => item.userId)
const signInMs = sessions.map((item) => item.ms)
const rateLimited = signed.filter((item) => item.error && /rate limit|too many|429/i.test(item.error))
check(
  'anonymous-sign-in',
  sessions.length === players,
  `${sessions.length}/${players} users, p95 ${percentile(signInMs, 95)?.toFixed(0) ?? 'n/a'} ms, rate-limited ${rateLimited.length}`,
)
if (rateLimited.length) {
  notes.push(
    `Anonymous sign-in stopped at ${sessions.length}. The default bucket is 30 new anonymous users per hour from one IP, and earlier connectivity checks already used some of it. Raise Authentication → Rate Limits → Anonymous users above 200 before the venue rehearsal.`,
  )
}
if (sessions.length < 2) {
  await writeReport()
  process.exit(1)
}

const host = sessions[0]
const created = await rpc(host.supabase, 'create_game', createArgs('hunter'))
const room = created.data?.game
check('host-creates-room', !created.error && room?.code && room?.phase === 'lobby', created.error ? messageOf(created.error) : `code ${room?.code}, ${created.ms.toFixed(0)} ms`)
if (!room?.code) {
  await writeReport()
  process.exit(1)
}

code = room.code
gameId = room.id
const others = sessions.slice(1)

let realtimeEvents = 0
let realtimeStatus = 'not-started'
const realtime = host.supabase
  .channel(`hunt-live-${code}`)
  .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'game_events' }, (payload) => {
    if (payload.new?.game_id === gameId) realtimeEvents += 1
  })
  .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'games' }, (payload) => {
    if (payload.new?.id === gameId) realtimeEvents += 1
  })
  .subscribe((status) => {
    realtimeStatus = status
  })
const subscribed = await waitFor(() => realtimeStatus === 'SUBSCRIBED' || realtimeStatus === 'CHANNEL_ERROR', 8000)
const joinResults = await Promise.all(
  others.map(async (session, index) => {
    const nickname = `P${String(index + 2).padStart(2, '0')}`
    const result = await rpc(session.supabase, 'join_game', {
      p_code: code,
      p_nickname: nickname,
      p_avatar: avatars[(index + 1) % avatars.length],
      p_agree: true,
    })
    return { session, nickname, ...result }
  }),
)
const joined = joinResults.filter((item) => !item.error && item.data?.me?.memberId)
const joinFailed = joinResults.filter((item) => item.error || item.data?.pending)
check(
  'parallel-joins',
  joined.length === others.length,
  `${joined.length}/${others.length} joined, p95 ${percentile(joined.map((item) => item.ms), 95)?.toFixed(0) ?? 'n/a'} ms, failures ${joinFailed.length}`,
)
if (joinFailed.length) {
  notes.push(`Join failures: ${joinFailed.slice(0, 3).map((item) => messageOf(item.error) || 'pending').join(' | ')}`)
}

const badCode = await rpc(others[0].supabase, 'join_game', {
  p_code: 'ZZZZZZ',
  p_nickname: 'Nope',
  p_avatar: 'owl',
  p_agree: true,
})
check('unknown-code-rejected', Boolean(badCode.error), badCode.error ? messageOf(badCode.error) : 'join succeeded')

const duplicate = await rpc(others[0].supabase, 'join_game', {
  p_code: code,
  p_nickname: 'Taken',
  p_avatar: 'bear',
  p_agree: true,
})
check(
  'same-user-rejoins',
  !duplicate.error && duplicate.data?.me?.memberId === joined[0]?.data?.me?.memberId,
  duplicate.error ? messageOf(duplicate.error) : duplicate.data?.me?.memberId,
)

await waitFor(() => realtimeEvents > 0, 8000)
const storedEvents = await host.supabase.from('game_events').select('id').eq('game_id', gameId)
check(
  'realtime-game-events',
  subscribed && realtimeStatus === 'SUBSCRIBED' && realtimeEvents > 0,
  `status ${realtimeStatus}, delivered ${realtimeEvents}, stored ${storedEvents.error ? messageOf(storedEvents.error) : (storedEvents.data?.length ?? 0)}`,
)

const hostList = await rpc(host.supabase, 'get_game_state', { p_code: code })
const memberCount = hostList.data?.members?.length ?? 0
check(
  'host-sees-roster',
  !hostList.error && memberCount === joined.length + 1,
  hostList.error ? messageOf(hostList.error) : `${memberCount} members`,
)

const sample = [host, ...joined.slice(0, Math.min(joined.length, 8)).map((item) => item.session)]
const snapshots = await Promise.all(sample.map((session) => rpc(session.supabase, 'get_game_state', { p_code: code })))
const counts = snapshots.map((item) => item.data?.members?.length ?? -1)
const sameIds = snapshots.every((item) => {
  const ids = (item.data?.members ?? []).map((member) => member.memberId).sort().join()
  const hostIds = (hostList.data?.members ?? []).map((member) => member.memberId).sort().join()
  return ids === hostIds
})
check(
  'roster-sync',
  snapshots.every((item) => !item.error) && sameIds && new Set(counts).size === 1,
  `counts ${counts.join(',')}, p95 ${percentile(snapshots.map((item) => item.ms), 95)?.toFixed(0) ?? 'n/a'} ms`,
)

const hunterTargets = joined.slice(0, huntersWanted - 1)
for (const target of hunterTargets) {
  const assigned = await rpc(host.supabase, 'set_member_role', {
    p_code: code,
    p_member_id: target.data.me.memberId,
    p_role: 'hunter',
  })
  if (assigned.error) notes.push(`Role assignment failed for ${target.nickname}: ${messageOf(assigned.error)}`)
}
const afterRoles = await rpc(host.supabase, 'get_game_state', { p_code: code })
const hunterCount = (afterRoles.data?.members ?? []).filter((member) => member.role === 'hunter').length
const runnerCount = (afterRoles.data?.members ?? []).filter((member) => member.role === 'runner').length
check(
  'role-assignment',
  !afterRoles.error && hunterCount === huntersWanted && hunterCount + runnerCount === memberCount,
  `${hunterCount} hunters, ${runnerCount} runners`,
)

const promoted = new Set(hunterTargets.map((item) => item.session.userId))
const hunterSessions = [
  { session: host, memberId: created.data.me.memberId },
  ...joined
    .filter((item) => promoted.has(item.session.userId))
    .map((item) => ({ session: item.session, memberId: item.data.me.memberId })),
]
const runnerSessions = joined
  .filter((item) => !promoted.has(item.session.userId))
  .map((item) => ({ session: item.session, memberId: item.data.me.memberId }))
const placed = []
async function publish(session, point) {
  const result = await rpc(session.supabase, 'update_location', {
    p_code: code,
    p_lat: point.lat,
    p_lng: point.lng,
    p_accuracy: 6,
    p_recorded_at: new Date().toISOString(),
  })
  placed.push({ session, point, ...result })
  return result
}

const points = new Map()
const publishJobs = []
sessions.forEach((session, index) => {
  const point = offset((index % 10) * 8 - 20, Math.floor(index / 10) * 8 - 12)
  points.set(session.userId, point)
  publishJobs.push(publish(session, point))
})
const published = await Promise.all(publishJobs)
const publishOk = published.filter((item) => !item.error)
check(
  'parallel-location-updates',
  publishOk.length === sessions.length,
  `${publishOk.length}/${sessions.length} accepted, p95 ${percentile(publishOk.map((item) => item.ms), 95)?.toFixed(0) ?? 'n/a'} ms`,
)

const runnerA = runnerSessions[0]
const runnerB = runnerSessions[1]
const hunter = hunterSessions[0]
if (runnerA && runnerB) {
  const moved = offset(40, 15)
  const move = await publish(runnerB.session, moved)
  const seen = await rpc(runnerA.session.supabase, 'get_game_state', { p_code: code })
  const mate = (seen.data?.teammates ?? []).find((item) => item.memberId === runnerB.memberId)
  const near = mate ? haversine(mate.lat, mate.lng, moved.lat, moved.lng) : null
  check(
    'runner-sees-teammate-move',
    !move.error && mate && near !== null && near < 5,
    mate ? `${near?.toFixed(1)} m from the published point` : move.error ? messageOf(move.error) : 'teammate missing',
  )
} else {
  check('runner-sees-teammate-move', false, 'need two runners')
}

if (hunter && runnerA) {
  const hunterView = await rpc(hunter.session.supabase, 'get_game_state', { p_code: code })
  const leaked = (hunterView.data?.teammates ?? []).some((item) => item.role === 'runner')
  check(
    'hunter-teammates-exclude-runners',
    !hunterView.error && !leaked,
    leaked ? 'runner coordinates were in teammates' : 'no runner coordinates',
  )
} else {
  check('hunter-teammates-exclude-runners', false, 'need a hunter and a runner')
}

const started = await rpc(host.supabase, 'start_game', { p_code: code })
check(
  'host-starts-game',
  !started.error && (started.data?.game?.phase === 'active' || started.data?.game?.phase === 'head_start'),
  started.error ? messageOf(started.error) : started.data?.game?.phase,
)

if (started.data?.game?.phase === 'active' && runnerA && hunter) {
  const truePoint = points.get(runnerA.session.userId)
  const revealed = started.data?.me?.role === 'hunter' ? { data: started.data, error: null } : await rpc(hunter.session.supabase, 'get_game_state', { p_code: code })
  const reveal = (revealed.data?.reveals ?? []).find((item) => item.memberId === runnerA.memberId)
  const distance = reveal && truePoint ? haversine(truePoint.lat, truePoint.lng, reveal.centerLat, reveal.centerLng) : null
  const moved = offset(120, 80)
  await publish(runnerA.session, moved)
  const afterMove = await rpc(hunter.session.supabase, 'get_game_state', { p_code: code })
  const held = (afterMove.data?.reveals ?? []).find((item) => item.memberId === runnerA.memberId)
  const heldStill = held && reveal && held.centerLat === reveal.centerLat && held.centerLng === reveal.centerLng
  const runnerView = await rpc(runnerA.session.supabase, 'get_game_state', { p_code: code })
  const runnerSeesHunters = (runnerView.data?.teammates ?? []).some((item) => item.role === 'hunter')
  check(
    'hunter-ping-is-offset',
    Boolean(reveal) && distance !== null && distance > 4 && distance <= reveal.radiusM && heldStill,
    reveal ? `offset ${distance?.toFixed(1)} m, radius ${reveal.radiusM}, held ${Boolean(heldStill)}` : `reveals ${revealed.data?.reveals?.length ?? 0}`,
  )
  check(
    'runner-state-hides-ping-table',
    !runnerView.error && (runnerView.data?.reveals ?? []).length === 0 && !runnerSeesHunters,
    `reveals ${(runnerView.data?.reveals ?? []).length}, hunter teammates ${runnerSeesHunters}`,
  )
  const runnerRows = await runnerA.session.supabase.from('ping_reveals').select('id').eq('game_id', gameId)
  const hunterRows = await hunter.session.supabase.from('ping_reveals').select('id').eq('game_id', gameId)
  check(
    'runner-cannot-select-ping-rows',
    !runnerRows.error && (runnerRows.data ?? []).length === 0 && !hunterRows.error && (hunterRows.data ?? []).length > 0,
    `runner ${runnerRows.error ? messageOf(runnerRows.error) : (runnerRows.data ?? []).length}, hunter ${hunterRows.error ? messageOf(hunterRows.error) : (hunterRows.data ?? []).length}`,
  )
} else {
  check('hunter-ping-is-offset', false, started.error ? messageOf(started.error) : `phase ${started.data?.game?.phase}`)
  check('runner-state-hides-ping-table', false, 'game did not start')
  check('runner-cannot-select-ping-rows', false, 'game did not start')
}

const locationReads = await Promise.all(
  sessions.slice(0, Math.min(sessions.length, 10)).map(async (session) => {
    const { data, error } = await session.supabase.from('player_locations').select('user_id,lat,lng')
    const foreign = (data ?? []).filter((row) => row.user_id !== session.userId)
    return { error, rows: data?.length ?? 0, foreign: foreign.length }
  }),
)
check(
  'direct-location-reads-are-own-rows',
  locationReads.every((item) => !item.error && item.foreign === 0 && item.rows <= 1),
  locationReads.map((item) => (item.error ? messageOf(item.error) : `${item.rows} own/${item.foreign} foreign`)).join(', '),
)

const outsider = sessions[1]
const second = await rpc(outsider.supabase, 'create_game', {
  ...createArgs('hunter'),
  p_nickname: 'Other',
  p_hunter_count: 1,
  p_max_players: 4,
})
const otherCode = second.data?.game?.code
const otherId = second.data?.game?.id
check('second-room-created', !second.error && Boolean(otherCode), second.error ? messageOf(second.error) : otherCode)
if (otherCode) {
  const peek = await rpc(host.supabase, 'get_game_state', { p_code: otherCode })
  const gameRow = await host.supabase.from('games').select('id').eq('id', otherId)
  const memberRow = await host.supabase.from('game_members').select('id').eq('game_id', otherId)
  const eventRow = await host.supabase.from('game_events').select('id').eq('game_id', otherId)
  check('outsider-rpc-rejected', Boolean(peek.error) && /not in this game/i.test(messageOf(peek.error)), peek.error ? messageOf(peek.error) : 'state returned')
  check(
    'cross-room-tables-hidden',
    (gameRow.data ?? []).length === 0 && (memberRow.data ?? []).length === 0 && (eventRow.data ?? []).length === 0,
    `games ${gameRow.data?.length ?? 0}, members ${memberRow.data?.length ?? 0}, events ${eventRow.data?.length ?? 0}`,
  )
}

const burst = await Promise.all(sessions.map((session) => rpc(session.supabase, 'get_game_state', { p_code: code })))
const burstOk = burst.filter((item) => !item.error)
const burstMs = burstOk.map((item) => item.ms)
check(
  'thirty-player-state-burst',
  burstOk.length === sessions.length,
  `${burstOk.length}/${sessions.length} ok, p50 ${percentile(burstMs, 50)?.toFixed(0) ?? 'n/a'} ms, p95 ${percentile(burstMs, 95)?.toFixed(0) ?? 'n/a'} ms, max ${Math.max(...burstMs, 0).toFixed(0)} ms`,
)

const memberSelect = await host.supabase.from('game_members').select('id').eq('game_id', gameId)
check(
  'member-select-does-not-recurse',
  !memberSelect.error && (memberSelect.data ?? []).length === memberCount,
  memberSelect.error ? messageOf(memberSelect.error) : `${memberSelect.data?.length ?? 0} rows`,
)

await host.supabase.removeChannel(realtime)
const ended = await rpc(host.supabase, 'end_game', { p_code: code })
check('room-ended', !ended.error && ended.data?.game?.phase === 'cancelled', ended.error ? messageOf(ended.error) : ended.data?.game?.phase)
if (otherCode) {
  const endedOther = await rpc(outsider.supabase, 'end_game', { p_code: otherCode })
  if (endedOther.error) notes.push(`Second room was not ended: ${messageOf(endedOther.error)}`)
}

await writeReport()
const failed = checks.filter((item) => !item.pass)
process.exit(failed.length ? 1 : 0)

async function waitFor(predicate, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (predicate()) return true
    await new Promise((resolve) => setTimeout(resolve, 200))
  }
  return predicate()
}

async function writeReport() {
  const failed = checks.filter((item) => !item.pass).length
  const lines = [
    `# Live Supabase game test`,
    ``,
    `Overall: ${failed ? 'FAIL' : 'PASS'}`,
    `Host: ${new URL(url).host}`,
    `Players signed in: ${sessions?.length ?? 0} of ${players}`,
    `Room: ${typeof code === 'string' ? code : 'not created'}`,
    ``,
    `| Check | Result | Detail |`,
    `| --- | --- | --- |`,
    ...checks.map((item) => `| ${item.name} | ${item.pass ? 'PASS' : 'FAIL'} | ${item.detail.replaceAll('|', '/')} |`),
    ``,
    ...notes.map((note) => `- ${note}`),
    ``,
  ]
  const outDir = path.join(root, 'scripts/live/out')
  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'report.md'), lines.join('\n'))
  await writeFile(path.join(outDir, 'report.json'), `${JSON.stringify({ checks, notes, players: sessions?.length ?? 0 }, null, 2)}\n`)
  console.log(`Report: ${path.join(outDir, 'report.md')}`)
  if (notes.length) {
    console.log('Notes:')
    for (const note of notes) console.log(`- ${note}`)
  }
}
