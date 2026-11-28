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
const HUNTER = { lat: 41.88271, lng: -87.6233 }
const HUNTER_TWO = { lat: 41.88269, lng: -87.62331 }
const RUNNER = { lat: 41.88262, lng: -87.6233 }
const OTHER = { lat: 41.88264, lng: -87.6233 }
const ACCURACY = 5

const rooms = []
const results = []

function record(name, pass, evidence) {
  results.push({ name, pass })
  console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  ${evidence}`)
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function client() {
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}

async function signIn(name) {
  const supabase = client()
  const { data, error } = await supabase.auth.signInAnonymously()
  if (error || !data.user) throw new Error(`${name} sign-in: ${error?.message ?? 'no user'}`)
  return supabase
}

async function rpc(supabase, fn, args) {
  const { data, error } = await supabase.rpc(fn, args)
  return { data, error: error ? error.message.split('\n')[0] : null }
}

function createArgs(mode, headStart, hunters = 1) {
  return {
    p_nickname: 'InfHost',
    p_avatar: 'wolf',
    p_mode: mode,
    p_role: 'hunter',
    p_center_lat: CENTER.lat,
    p_center_lng: CENTER.lng,
    p_radius_m: 200,
    p_jail_lat: CENTER.lat,
    p_jail_lng: CENTER.lng,
    p_hunter_count: hunters,
    p_max_players: 10,
    p_head_start_seconds: headStart,
    p_duration_seconds: 300,
    p_ping_interval_seconds: 90,
    p_ping_radius_m: 35,
    p_jailbreak_enabled: false,
    p_jailbreak_hold_seconds: 5,
    p_agree: true,
  }
}

async function locate(supabase, code, point, recordedAt = new Date().toISOString()) {
  return rpc(supabase, 'update_location', {
    p_code: code,
    p_lat: point.lat,
    p_lng: point.lng,
    p_accuracy: ACCURACY,
    p_recorded_at: recordedAt,
  })
}

async function state(supabase, code) {
  const result = await rpc(supabase, 'get_game_state', { p_code: code })
  if (result.error) throw new Error(result.error)
  return result.data
}

function participantsReady(snapshot) {
  return snapshot.members
    .filter((member) => member.role === 'hunter' || member.role === 'runner')
    .every((member) => member.locationReady === true)
}

async function publishFixes(code, fixes) {
  const uploaded = []
  for (const fix of fixes) {
    const result = await locate(fix.supabase, code, fix.point)
    uploaded.push(`${fix.name}:${result.error ?? (result.data?.accepted === true ? 'accepted' : JSON.stringify(result.data))}`)
    if (result.error || result.data?.accepted !== true) {
      return { ok: false, detail: uploaded.join(' ') }
    }
  }
  const snapshot = await state(fixes[0].supabase, code)
  const ready = participantsReady(snapshot)
  return { ok: ready, detail: `${uploaded.join(' ')} ready=${ready}` }
}

const host = await signIn('host')
const hunterTwo = await signIn('hunter2')
const runner = await signIn('runner')
const other = await signIn('other')
record('three anonymous sessions', true, 'host, second hunter, runner, and other')

try {
  const forced = await rpc(host, 'create_game', createArgs('classic', 0))
  if (forced.error) throw new Error(forced.error)
  rooms.push(forced.data.game.code)
  record(
    'new games are forced to infection',
    forced.data.game.mode === 'infection' && forced.data.game.jailbreakEnabled === false,
    `mode=${forced.data.game.mode} jailbreak=${forced.data.game.jailbreakEnabled}`,
  )
  const outsider = await rpc(other, 'get_game_state', { p_code: forced.data.game.code })
  record('cross-room state is rejected', /not in this game/i.test(outsider.error ?? ''), outsider.error ?? 'allowed')

  const timerCreated = await rpc(host, 'create_game', createArgs('infection', 0))
  if (timerCreated.error) throw new Error(timerCreated.error)
  const timerCode = timerCreated.data.game.code
  rooms.push(timerCode)
  const timerJoin = await rpc(runner, 'join_game', { p_code: timerCode, p_nickname: 'TimerRunner', p_avatar: 'fox', p_agree: true })
  if (timerJoin.error) throw new Error(timerJoin.error)
  const timerFixes = await publishFixes(timerCode, [
    { supabase: host, name: 'host', point: HUNTER },
    { supabase: runner, name: 'runner', point: RUNNER },
  ])
  record('timer-room GPS accepted before start', timerFixes.ok, timerFixes.detail)
  const timerStarted = timerFixes.ok ? await rpc(host, 'start_game', { p_code: timerCode }) : { error: 'skipped because GPS was not ready' }
  record(
    'timer room started with fresh GPS',
    !timerStarted.error && timerStarted.data?.game?.phase === 'active',
    timerStarted.error ?? timerStarted.data.game.phase,
  )

  const created = await rpc(host, 'create_game', createArgs('infection', 20))
  if (created.error) throw new Error(created.error)
  const code = created.data.game.code
  rooms.push(code)
  const joined = await rpc(runner, 'join_game', { p_code: code, p_nickname: 'InfRunner', p_avatar: 'fox', p_agree: true })
  if (joined.error) throw new Error(joined.error)
  const third = await rpc(other, 'join_game', { p_code: code, p_nickname: 'InfOther', p_avatar: 'hawk', p_agree: true })
  if (third.error) throw new Error(third.error)
  record('create and join', joined.data.me.role === 'runner' && third.data.me.role === 'runner', code)

  const fixes = await publishFixes(code, [
    { supabase: host, name: 'host', point: HUNTER },
    { supabase: runner, name: 'runner', point: RUNNER },
    { supabase: other, name: 'other', point: OTHER },
  ])
  record('fresh GPS accepted for every hunter and runner', fixes.ok, fixes.detail)

  const started = fixes.ok ? await rpc(host, 'start_game', { p_code: code }) : { error: 'skipped because GPS was not ready' }
  if (started.error) throw new Error(started.error)
  record('match started after GPS readiness', started.data.game.phase === 'head_start', started.data.game.phase)

  const hidden = await state(host, code)
  const hiddenTracks = JSON.stringify(hidden.tracks ?? [])
  record(
    'head start hides runner locations from the hunter',
    hidden.game.phase === 'head_start' && !hiddenTracks.includes(String(RUNNER.lat)) && !hiddenTracks.includes(String(OTHER.lat)),
    `phase=${hidden.game.phase} tracks=${(hidden.tracks ?? []).map((item) => item.nickname).join(',') || 'none'}`,
  )
  const runnerHead = await state(runner, code)
  const runnerHeadBlob = JSON.stringify(runnerHead)
  record(
    'runner cannot see the hunter during the head start',
    !runnerHeadBlob.includes(String(HUNTER.lat)) &&
      (runnerHead.teammates ?? []).every((mate) => mate.role !== 'hunter') &&
      (runnerHead.tracks ?? []).every((item) => item.role !== 'hunter'),
    `teammates=${(runnerHead.teammates ?? []).map((mate) => `${mate.nickname}:${mate.role}`).join(',') || 'none'}`,
  )

  let live = hidden
  const deadline = Date.now() + 45000
  while (Date.now() < deadline && live.game.phase === 'head_start') {
    await sleep(2000)
    live = await state(host, code)
  }
  const seesRunner = (live.tracks ?? []).some((item) => item.nickname === 'InfRunner' && item.role === 'runner' && item.lat === RUNNER.lat)
  const seesOther = (live.tracks ?? []).some((item) => item.nickname === 'InfOther' && item.role === 'runner')
  record(
    'hunter receives live runner tracks after the head start',
    live.game.phase === 'active' && seesRunner && seesOther,
    `phase=${live.game.phase} tracks=${(live.tracks ?? []).map((item) => item.nickname).join(',') || 'none'}`,
  )
  await locate(runner, code, RUNNER)
  await locate(other, code, { lat: OTHER.lat + 0.00003, lng: OTHER.lng })
  const moved = await state(host, code)
  const movedOther = (moved.tracks ?? []).find((item) => item.nickname === 'InfOther')
  const movedLat = OTHER.lat + 0.00003
  record(
    'a fresh runner upload is visible to the hunter',
    Math.abs((movedOther?.lat ?? 0) - movedLat) < 0.0000001,
    `lat=${movedOther?.lat ?? 'missing'}`,
  )
  const runnerView = await state(runner, code)
  const runnerBlob = JSON.stringify(runnerView)
  record(
    'runner payload has no hunter coordinates',
    !runnerBlob.includes(String(HUNTER.lat)) &&
      (runnerView.teammates ?? []).every((mate) => mate.role !== 'hunter') &&
      (runnerView.tracks ?? []).every((item) => item.role !== 'hunter'),
    `teammates=${(runnerView.teammates ?? []).map((mate) => mate.role).join(',') || 'none'}`,
  )

  const runnerId = joined.data.me.memberId
  await locate(host, code, HUNTER)
  await locate(runner, code, RUNNER)
  const requested = await rpc(host, 'request_tag', { p_code: code, p_runner_id: runnerId, p_key: `live-inf-${Date.now()}` })
  record(
    'physical tag request',
    !requested.error && requested.data.pendingTags.some((tag) => tag.status === 'pending' && tag.runnerNickname === 'InfRunner'),
    requested.error ?? requested.data.pendingTags.map((tag) => `${tag.runnerNickname}:${tag.status}`).join(','),
  )
  const pending = await state(runner, code)
  const tagId = pending.pendingTags.find((tag) => tag.runnerMemberId === runnerId && tag.status === 'pending')?.id
  const infected = tagId ? await rpc(runner, 'respond_tag', { p_code: code, p_tag_id: tagId, p_decision: 'accept' }) : { error: 'no pending tag' }
  const hostAfter = infected.error ? null : await state(host, code)
  record(
    'confirmed tag converts the runner and updates counts',
    !infected.error && infected.data.me.role === 'hunter' && infected.data.stats.hunters === hostAfter.stats.hunters && infected.data.stats.hunters === 2,
    infected.error ?? `role=${infected.data.me.role} hunters=${infected.data.stats.hunters} runners=${infected.data.stats.survivingRunners} hostHunters=${hostAfter.stats.hunters}`,
  )
  const newly = infected.error ? [] : infected.data.tracks ?? []
  record(
    'infected hunter can see the remaining runner',
    newly.some((item) => item.nickname === 'InfOther' && item.role === 'runner') && !JSON.stringify(newly).includes(String(HUNTER.lat)),
    newly.length ? newly.map((item) => `${item.nickname}:${item.role}`).join(',') : 'no tracks on the converted player',
  )

  const stale = await locate(host, code, HUNTER, new Date(Date.now() - 2 * 60 * 1000).toISOString())
  record('stale GPS is rejected', /stale/i.test(stale.error ?? ''), stale.error ?? 'the old fix was accepted')

  await sleep(16000)
  await locate(host, code, HUNTER)
  await locate(other, code, OTHER)
  const otherId = third.data.me.memberId
  const second = await rpc(host, 'request_tag', { p_code: code, p_runner_id: otherId, p_key: `live-inf-final-${Date.now()}` })
  record('final tag request', !second.error, second.error ?? 'pending')
  if (!second.error) {
    const otherState = await state(other, code)
    const finalId = otherState.pendingTags.find((tag) => tag.status === 'pending' && tag.runnerMemberId === otherId)?.id
    const closed = finalId ? await rpc(other, 'respond_tag', { p_code: code, p_tag_id: finalId, p_decision: 'accept' }) : { error: 'no pending tag' }
    record(
      'infecting the last runner ends the match for the hunters',
      !closed.error && closed.data.game.winner === 'hunters' && closed.data.game.phase === 'finished' && (closed.data.tracks ?? []).length === 0,
      closed.error ?? `winner=${closed.data.game.winner} phase=${closed.data.game.phase} tracks=${(closed.data.tracks ?? []).length}`,
    )
    const stopped = await locate(host, code, HUNTER)
    record('tracking stops after the match ends', /game is over/i.test(stopped.error ?? ''), stopped.error ?? 'upload still accepted')
  }

  const both = await rpc(host, 'create_game', createArgs('infection', 0, 2))
  if (both.error) throw new Error(both.error)
  const bothCode = both.data.game.code
  rooms.push(bothCode)
  const secondHunter = await rpc(hunterTwo, 'join_game', { p_code: bothCode, p_nickname: 'InfHunter', p_avatar: 'lynx', p_agree: true })
  const runnerA = await rpc(runner, 'join_game', { p_code: bothCode, p_nickname: 'RunnerA', p_avatar: 'fox', p_agree: true })
  const runnerB = await rpc(other, 'join_game', { p_code: bothCode, p_nickname: 'RunnerB', p_avatar: 'hawk', p_agree: true })
  if (secondHunter.error || runnerA.error || runnerB.error) throw new Error(secondHunter.error || runnerA.error || runnerB.error)
  const assigned = await rpc(host, 'set_member_role', { p_code: bothCode, p_member_id: secondHunter.data.me.memberId, p_role: 'hunter' })
  if (assigned.error) throw new Error(assigned.error)
  const bothFixes = await publishFixes(bothCode, [
    { supabase: host, name: 'host', point: HUNTER },
    { supabase: hunterTwo, name: 'hunter2', point: HUNTER_TWO },
    { supabase: runner, name: 'runnerA', point: RUNNER },
    { supabase: other, name: 'runnerB', point: OTHER },
  ])
  record('simultaneous-room GPS accepted', bothFixes.ok, bothFixes.detail)
  const bothStarted = bothFixes.ok ? await rpc(host, 'start_game', { p_code: bothCode }) : { error: 'skipped because GPS was not ready' }
  record('simultaneous room started', !bothStarted.error && bothStarted.data?.game?.phase === 'active', bothStarted.error ?? bothStarted.data.game.phase)
  if (!bothStarted.error) {
    await locate(host, bothCode, HUNTER)
    await locate(hunterTwo, bothCode, HUNTER_TWO)
    await locate(runner, bothCode, RUNNER)
    await locate(other, bothCode, OTHER)
    const [firstTag, secondTag] = await Promise.all([
      rpc(host, 'request_tag', { p_code: bothCode, p_runner_id: runnerA.data.me.memberId, p_key: `sim-a-${Date.now()}` }),
      rpc(hunterTwo, 'request_tag', { p_code: bothCode, p_runner_id: runnerB.data.me.memberId, p_key: `sim-b-${Date.now()}` }),
    ])
    const after = await state(host, bothCode)
    const pendingNames = after.pendingTags.filter((tag) => tag.status === 'pending').map((tag) => tag.runnerNickname).sort()
    record(
      'two hunters can request tags at the same time',
      !firstTag.error && !secondTag.error && pendingNames.join(',') === 'RunnerA,RunnerB',
      firstTag.error || secondTag.error || pendingNames.join(',') || 'none',
    )
  }

  if (!timerStarted.error) {
    let timerState = await state(host, timerCode)
    const waitMs = Math.max(0, (timerState.game.remainingMs ?? 0) + 3000)
    record('timer room still has a surviving runner', timerState.stats.survivingRunners >= 1 && timerState.game.phase === 'active', `runners=${timerState.stats.survivingRunners} remainingMs=${timerState.game.remainingMs}`)
    if (waitMs > 0) await sleep(waitMs)
    await locate(host, timerCode, HUNTER).catch(() => undefined)
    timerState = await state(host, timerCode)
    record(
      'timer expiration gives the win to the runners',
      timerState.game.phase === 'finished' && timerState.game.winner === 'runners' && (timerState.tracks ?? []).length === 0,
      `phase=${timerState.game.phase} winner=${timerState.game.winner} tracks=${(timerState.tracks ?? []).length}`,
    )
  }
} catch (error) {
  record('infection live audit', false, error instanceof Error ? error.message : String(error))
} finally {
  for (const code of rooms) {
    const ended = await rpc(host, 'end_game', { p_code: code }).catch((error) => ({ error: error instanceof Error ? error.message : String(error) }))
    if (ended.error && !/finished|over|cancelled|not in this game/i.test(ended.error)) console.log(`cleanup ${code} ${ended.error}`)
  }
}

const failed = results.filter((item) => !item.pass).length
console.log(`SUMMARY  ${results.length - failed} pass, ${failed} fail`)
process.exit(failed ? 1 : 0)
