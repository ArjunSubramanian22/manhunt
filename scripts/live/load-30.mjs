import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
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

const PLAYERS = 30
const HUNTERS = 5
const DURATION_MS = Number(process.env.LOAD_DURATION_MS || 25 * 60 * 1000)
const TICK_MS = 4000
const CENTER = { lat: 41.8826, lng: -87.6233 }
const ACCURACY = 5

const locationMs = []
const stateMs = []
const locationBytes = []
const stateBytes = []
const errors = []
const propagationMs = []
let locationOk = 0
let stateOk = 0
let tagsRequested = 0
let tagsAccepted = 0
let tagsDisputed = 0
let conversions = 0

function client() {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function percentile(values, p) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[index]
}

function bytes(value) {
  return Buffer.byteLength(JSON.stringify(value ?? null))
}

async function rpc(supabase, fn, args) {
  const started = Date.now()
  const { data, error } = await supabase.rpc(fn, args)
  return { data, error: error ? error.message.split('\n')[0] : null, ms: Date.now() - started }
}

async function pool(items, limit, task) {
  const results = new Array(items.length)
  let cursor = 0
  async function worker() {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await task(items[index], index)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => worker()))
  return results
}

async function signIn(index) {
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const supabase = client()
    const { data, error } = await supabase.auth.signInAnonymously()
    if (!error && data.session && data.user) return { supabase, userId: data.user.id }
    const message = error?.message ?? 'no session'
    if (!/429|rate|too many/i.test(message) || attempt === 3) throw new Error(`sign-in ${index}: ${message}`)
    await sleep(2000 * (attempt + 1))
  }
  throw new Error(`sign-in ${index}: gave up`)
}

function point(index, tick) {
  const angle = (index / PLAYERS) * Math.PI * 2 + tick * 0.15
  const radius = 0.00015 + (index % 5) * 0.00004
  return {
    lat: CENTER.lat + Math.cos(angle) * radius,
    lng: CENTER.lng + Math.sin(angle) * radius,
  }
}

async function locate(player, tick) {
  const here = point(player.index, tick)
  player.lat = here.lat
  player.lng = here.lng
  const result = await rpc(player.supabase, 'update_location', {
    p_code: player.code,
    p_lat: here.lat,
    p_lng: here.lng,
    p_accuracy: ACCURACY,
    p_recorded_at: new Date().toISOString(),
  })
  locationMs.push(result.ms)
  locationBytes.push(bytes(result.data ?? result.error))
  if (result.error || result.data?.accepted !== true) errors.push(`location ${player.name}: ${result.error ?? 'not accepted'}`)
  else locationOk += 1
  return result
}

async function readState(player) {
  const result = await rpc(player.supabase, 'get_game_state', { p_code: player.code })
  stateMs.push(result.ms)
  stateBytes.push(bytes(result.data ?? result.error))
  if (result.error) errors.push(`state ${player.name}: ${result.error}`)
  else stateOk += 1
  return result
}

const startedAt = Date.now()
console.log(`Signing in ${PLAYERS} players`)
const players = []
for (let index = 0; index < PLAYERS; index += 1) {
  const session = await signIn(index)
  players.push({
    ...session,
    index,
    name: index === 0 ? 'Host' : `P${String(index).padStart(2, '0')}`,
    role: index < HUNTERS ? 'hunter' : 'runner',
    code: '',
    memberId: '',
    lat: CENTER.lat,
    lng: CENTER.lng,
    quietUntil: 0,
  })
  if (index % 5 === 4) console.log(`signed in ${index + 1}`)
}

const host = players[0]
const created = await rpc(host.supabase, 'create_game', {
  p_nickname: 'Host',
  p_avatar: 'wolf',
  p_mode: 'infection',
  p_role: 'hunter',
  p_center_lat: CENTER.lat,
  p_center_lng: CENTER.lng,
  p_radius_m: 200,
  p_jail_lat: CENTER.lat,
  p_jail_lng: CENTER.lng,
  p_hunter_count: HUNTERS,
  p_max_players: 30,
  p_head_start_seconds: 0,
  p_duration_seconds: 1800,
  p_ping_interval_seconds: 90,
  p_ping_radius_m: 35,
  p_jailbreak_enabled: false,
  p_jailbreak_hold_seconds: 5,
  p_agree: true,
})
if (created.error) {
  console.error('FAIL create', created.error)
  process.exit(1)
}
const code = created.data.game.code
host.code = code
host.memberId = created.data.me.memberId
console.log(`Room ${code}`)

for (const player of players.slice(1)) {
  const joined = await rpc(player.supabase, 'join_game', {
    p_code: code,
    p_nickname: player.name,
    p_avatar: 'fox',
    p_agree: true,
  })
  if (joined.error) throw new Error(`${player.name} join: ${joined.error}`)
  player.code = code
  player.memberId = joined.data.me.memberId
}
for (const player of players.slice(1, HUNTERS)) {
  const assigned = await rpc(host.supabase, 'set_member_role', {
    p_code: code,
    p_member_id: player.memberId,
    p_role: 'hunter',
  })
  if (assigned.error) throw new Error(`role ${player.name}: ${assigned.error}`)
}

console.log('Uploading the opening fixes')
await pool(players, 8, (player) => locate(player, 0))
const ready = await readState(host)
const unready = (ready.data?.members ?? []).filter((member) => (member.role === 'hunter' || member.role === 'runner') && member.locationReady !== true)
if (unready.length) {
  console.error('FAIL readiness', unready.map((member) => member.nickname).join(','))
  await rpc(host.supabase, 'end_game', { p_code: code })
  process.exit(1)
}
const started = await rpc(host.supabase, 'start_game', { p_code: code })
if (started.error || started.data?.game?.phase !== 'active') {
  console.error('FAIL start', started.error ?? started.data?.game?.phase)
  await rpc(host.supabase, 'end_game', { p_code: code })
  process.exit(1)
}
console.log('Match active')

const playStarted = Date.now()
const deadline = playStarted + DURATION_MS
let tick = 1
let nextPropagation = playStarted + 20000
let nextTag = playStarted + 30000
let infections = 0

try {
  while (Date.now() < deadline) {
    const tickStarted = Date.now()
    const active = players.filter((player) => player.quietUntil <= tickStarted)
    await pool(active, 8, async (player) => {
      await locate(player, tick)
      await readState(player)
    })

    if (tick % 15 === 0) {
      const quiet = players.filter((player) => player.role === 'runner').slice(0, 3)
      for (const player of quiet) player.quietUntil = Date.now() + 20000
      console.log(`disconnect ${quiet.map((player) => player.name).join(',')}`)
    }

    if (tickStarted >= nextPropagation) {
      nextPropagation = tickStarted + 45000
      const subject = players.find((player) => player.role === 'runner')
      const marker = CENTER.lat + 0.0004 + (tick % 7) * 0.00001
      const sent = Date.now()
      const moved = await rpc(subject.supabase, 'update_location', {
        p_code: code,
        p_lat: marker,
        p_lng: CENTER.lng,
        p_accuracy: ACCURACY,
        p_recorded_at: new Date().toISOString(),
      })
      if (!moved.error && moved.data?.accepted === true) {
        let delay = null
        for (let look = 0; look < 8; look += 1) {
          const seen = await rpc(host.supabase, 'get_game_state', { p_code: code })
          const track = (seen.data?.tracks ?? []).find((item) => item.memberId === subject.memberId)
          if (track && Math.abs(track.lat - marker) < 0.0000001) {
            delay = Date.now() - sent
            break
          }
          await sleep(1000)
        }
        if (delay == null) errors.push(`propagation missed ${subject.name}`)
        else propagationMs.push(delay)
      } else errors.push(`propagation upload ${moved.error ?? 'not accepted'}`)
    }

    if (tickStarted >= nextTag && infections < 4) {
      nextTag = tickStarted + 20000
      const hunter = players.find((player) => player.role === 'hunter' && player.quietUntil <= tickStarted)
      const target = players.find((player) => player.role === 'runner')
      if (hunter && target) {
        const requested = await rpc(hunter.supabase, 'request_tag', {
          p_code: code,
          p_runner_id: target.memberId,
          p_key: `load-${hunter.index}-${tick}`,
        })
        tagsRequested += 1
        if (requested.error) errors.push(`tag ${hunter.name}: ${requested.error}`)
        else {
          const tag = (requested.data?.pendingTags ?? []).find((item) => item.runnerMemberId === target.memberId && item.status === 'pending')
          if (tag) {
            const decision = infections % 2 === 0 ? 'accept' : 'dispute'
            const answered = await rpc(target.supabase, 'respond_tag', { p_code: code, p_tag_id: tag.id, p_decision: decision })
            if (answered.error) errors.push(`answer ${target.name}: ${answered.error}`)
            else if (decision === 'accept') {
              tagsAccepted += 1
              infections += 1
              conversions += 1
              target.role = 'hunter'
            } else tagsDisputed += 1
          }
        }
      }
    }

    if (tick % 15 === 0) {
      const elapsed = Math.round((Date.now() - playStarted) / 1000)
      console.log(`t=${elapsed}s location p50=${percentile(locationMs, 50)} state p50=${percentile(stateMs, 50)} errors=${errors.length} infections=${conversions}`)
    }
    tick += 1
    const remain = TICK_MS - (Date.now() - tickStarted)
    if (remain > 0) await sleep(remain)
  }
} finally {
  const ended = await rpc(host.supabase, 'end_game', { p_code: code })
  if (ended.error && !/finished|over|cancelled/i.test(ended.error)) console.log(`cleanup ${code} ${ended.error}`)
}

const uniqueErrors = [...new Set(errors)]
const report = {
  room: code,
  players: PLAYERS,
  hunters: HUNTERS,
  durationSeconds: Math.round((Date.now() - playStarted) / 1000),
  location: {
    ok: locationOk,
    samples: locationMs.length,
    p50: percentile(locationMs, 50),
    p95: percentile(locationMs, 95),
    p99: percentile(locationMs, 99),
    bytesP50: percentile(locationBytes, 50),
    bytesP95: percentile(locationBytes, 95),
  },
  state: {
    ok: stateOk,
    samples: stateMs.length,
    p50: percentile(stateMs, 50),
    p95: percentile(stateMs, 95),
    p99: percentile(stateMs, 99),
    bytesP50: percentile(stateBytes, 50),
    bytesP95: percentile(stateBytes, 95),
  },
  propagation: {
    samples: propagationMs.length,
    p50: percentile(propagationMs, 50),
    p95: percentile(propagationMs, 95),
    p99: percentile(propagationMs, 99),
  },
  tagsRequested,
  tagsAccepted,
  tagsDisputed,
  conversions,
  errorCount: errors.length,
  errorRate: (locationMs.length + stateMs.length) === 0 ? 1 : errors.length / (locationMs.length + stateMs.length),
  contentionErrors: errors.filter((item) => /lock|timeout|deadlock|contention|could not obtain/i.test(item)).length,
  uniqueErrors: uniqueErrors.slice(0, 30),
  wallSeconds: Math.round((Date.now() - startedAt) / 1000),
}
mkdirSync(new URL('./out/', import.meta.url), { recursive: true })
writeFileSync(new URL('./out/load-30.json', import.meta.url), JSON.stringify(report, null, 2))
console.log(JSON.stringify(report, null, 2))
console.log('SUMMARY load-30')
process.exit(report.errorRate > 0.05 || report.location.samples < 100 ? 1 : 0)
