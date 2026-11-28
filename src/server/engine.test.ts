import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { gameStateSchema, type GameState } from '@/domain'
import { haversineMeters } from '@/lib/geo'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'
const C = '33333333-3333-4333-8333-333333333333'
const D = '44444444-4444-4444-8444-444444444444'
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

let db: PGlite

function parseState(value: unknown): GameState {
  const parsed = gameStateSchema.safeParse(value)
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n')
    throw new Error(`${details}\n${JSON.stringify(value).slice(0, 800)}`)
  }
  return parsed.data
}

async function exec(sql: string) {
  try {
    return await db.exec(sql)
  } catch (error) {
    await db.exec('rollback').catch(() => undefined)
    throw error
  }
}

async function one<T>(sql: string): Promise<T> {
  try {
    const result = await db.query<{ result: T }>(sql)
    const row = result.rows[0]
    if (!row) throw new Error(`No row: ${sql.slice(0, 120)}`)
    return row.result
  } catch (error) {
    await db.exec('rollback').catch(() => undefined)
    throw error
  }
}

async function asUser(id: string) {
  await exec('reset role')
  await exec(`select set_config('app.user_id', '${id}', false)`)
  await exec('set role authenticated')
}

async function at(iso: string) {
  await exec('reset role')
  await exec(`select set_config('hunt.now', '${iso}', false)`)
}

async function createGame(options?: {
  mode?: 'classic' | 'infection'
  role?: 'hunter' | 'runner' | 'referee'
  hunters?: number
  maxPlayers?: number
  headStart?: number
  duration?: number
  ping?: number
  jailbreak?: boolean
}) {
  const mode = options?.mode ?? 'classic'
  const role = options?.role ?? 'hunter'
  const hunters = options?.hunters ?? 1
  const maxPlayers = options?.maxPlayers ?? 10
  await exec(`select set_config('hunt.allow_classic', '${mode === 'classic' ? 'on' : ''}', false)`)
  const headStart = options?.headStart ?? 0
  const duration = options?.duration ?? 300
  const ping = options?.ping ?? 30
  const jailbreak = options?.jailbreak ?? true
  return parseState(
    await one(
      `select public.create_game(
        p_nickname => 'Alex',
        p_avatar => 'wolf',
        p_mode => '${mode}',
        p_role => '${role}',
        p_center_lat => 42.12,
        p_center_lng => -88,
        p_radius_m => 1000,
        p_jail_lat => 42.12022,
        p_jail_lng => -88,
        p_hunter_count => ${hunters},
        p_max_players => ${maxPlayers},
        p_head_start_seconds => ${headStart},
        p_duration_seconds => ${duration},
        p_ping_interval_seconds => ${ping},
        p_ping_radius_m => 35,
        p_jailbreak_enabled => ${jailbreak},
        p_jailbreak_hold_seconds => 5,
        p_agree => true
      ) as result`,
    ),
  )
}

async function joinCode(code: string, nickname: string, avatar: string) {
  return one(
    `select public.join_game(
      p_code => '${code}',
      p_nickname => '${nickname}',
      p_avatar => '${avatar}',
      p_agree => true
    ) as result`,
  )
}

async function locate(code: string, lat: number, lng: number, when: string, accuracy = 5) {
  await one(
    `select public.update_location(
      p_code => '${code}',
      p_lat => ${lat},
      p_lng => ${lng},
      p_accuracy => ${accuracy},
      p_recorded_at => '${when}'
    ) as result`,
  )
  return parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
}

beforeAll(async () => {
  db = new PGlite()
  await db.waitReady
  await exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid
    language sql stable as $$
      select nullif(current_setting('app.user_id', true), '')::uuid;
    $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then
        create role authenticated;
      end if;
      if not exists (select 1 from pg_roles where rolname = 'anon') then
        create role anon;
      end if;
    end $$;
    grant authenticated to current_user;
    grant anon to current_user;
    grant usage on schema auth to authenticated, anon, public;
    grant execute on function auth.uid() to authenticated, anon, public;
  `)
  for (const file of ['0001_schema.sql', '0002_engine.sql', '0003_api.sql', '0004_security.sql', '0005_members_rls.sql', '0006_powerups.sql', '0007_tag_expiry_message.sql', '0008_infection_live.sql', '0009_reliability.sql', '0010_location_lock_order.sql']) {
    await exec(readFileSync(path.join(ROOT, 'supabase/migrations', file), 'utf8'))
  }
  await exec(`insert into auth.users (id) values ('${A}'), ('${B}'), ('${C}'), ('${D}')`)
  await exec(`select set_config('hunt.allow_time_override', 'on', false)`)
}, 120000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await exec('reset role')
  await exec('delete from private.rate_limits')
})

describe('authoritative hunt engine', () => {
  it('creates a private room and restores the same member', async () => {
    await at('2026-06-01T15:00:00Z')
    await asUser(A)
    const created = await createGame()
    expect(created.game.code).toMatch(/^[A-Z2-9]{6}$/)
    expect(created.serverNow.startsWith('2026-06-01T15:00:00')).toBe(true)
    expect(created.me.isHost).toBe(true)
    expect(created.members).toHaveLength(1)

    await asUser(B)
    const joined = parseState(await joinCode(created.game.code, 'Blair', 'fox'))
    expect(joined.me.role).toBe('runner')
    const again = parseState(await joinCode(created.game.code, 'Blair', 'fox'))
    expect(again.me.memberId).toBe(joined.me.memberId)
    expect(again.members).toHaveLength(2)

    await asUser(C)
    await expect(joinCode(created.game.code, 'Blair', 'hawk')).rejects.toThrow(/nickname/i)
  })

  it('hides raw coordinates and keeps one shared ping', async () => {
    await at('2026-06-01T16:00:00Z')
    await asUser(A)
    const created = await createGame()
    const code = created.game.code
    await asUser(B)
    const blair = parseState(await joinCode(code, 'Blair', 'fox'))
    await asUser(C)
    await joinCode(code, 'Casey', 'hawk')
    await asUser(A)
    const started = parseState(await one(`select public.start_game(p_code => '${code}') as result`))
    expect(started.game.phase).toBe('active')

    const hunter = await locate(code, 42.123456, -88, '2026-06-01T16:00:00Z')
    await asUser(B)
    await locate(code, 42.1235, -88.0002, '2026-06-01T16:00:00Z')
    await asUser(C)
    await locate(code, 42.12022, -88, '2026-06-01T16:00:00Z')

    await asUser(A)
    const tooFar = locate(code, 42.123456, -88, '2026-06-01T16:00:00Z')
    await expect(
      one(
        `select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'tag-far-001') as result`,
      ),
    ).resolves.toBeTruthy()
    const tagged = parseState(
      await one(
        `select public.get_game_state(p_code => '${code}') as result`,
      ),
    )
    expect(tagged.pendingTags[0]?.runnerNickname).toBe('Blair')
    expect(JSON.stringify(tagged.tagTargets)).not.toMatch(/distance/i)
    expect(tagged.reveals).toEqual([])
    void tooFar
    void hunter

    await asUser(B)
    const runnerView = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(JSON.stringify(runnerView)).not.toContain('42.123456')
    expect(runnerView.reveals).toEqual([])
    expect(runnerView.refereeLocations).toEqual([])
    expect(runnerView.teammates.every((mate) => mate.role === 'runner')).toBe(true)

    const tagId = runnerView.pendingTags[0]?.id
    expect(tagId).toBeTruthy()
    const jailed = parseState(
      await one(`select public.respond_tag(p_code => '${code}', p_tag_id => '${tagId}', p_decision => 'accept') as result`),
    )
    expect(jailed.me.status).toBe('jailed')

    await asUser(C)
    await locate(code, 42.12022, -88, '2026-06-01T16:00:00Z')
    await one(`select public.start_jailbreak(p_code => '${code}') as result`)
    await at('2026-06-01T16:00:05Z')
    await asUser(C)
    const freed = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(freed.stats.successfulJailbreaks).toBe(1)
    expect(freed.members.find((member) => member.nickname === 'Blair')?.status).toBe('active')

    await at('2026-06-01T16:00:20Z')
    await asUser(A)
    await locate(code, 42.123456, -88, '2026-06-01T16:00:20Z')
    await asUser(B)
    const warned = await locate(code, 42.1235, -88.0002, '2026-06-01T16:00:20Z')
    expect(warned.me.proximity === 'danger' || warned.me.proximity === 'warning').toBe(true)
    await asUser(C)
    await locate(code, 42.12022, -88, '2026-06-01T16:00:20Z')
    await at('2026-06-01T16:00:35Z')
    await asUser(A)
    const firstPing = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const reveal = firstPing.reveals.find((item) => item.nickname === 'Blair')
    expect(reveal).toBeTruthy()
    const offset = haversineMeters(42.1235, -88.0002, reveal!.centerLat, reveal!.centerLng)
    expect(offset).toBeGreaterThan(4)
    expect(offset).toBeLessThanOrEqual(reveal!.radiusM)
    const secondPing = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const again = secondPing.reveals.find((item) => item.nickname === 'Blair')
    expect(again?.centerLat).toBe(reveal?.centerLat)
    expect(again?.centerLng).toBe(reveal?.centerLng)
    expect(firstPing.teammates.some((mate) => mate.nickname === 'Blair')).toBe(false)

    await exec('reset role')
    await exec(`select set_config('app.user_id', '${B}', false)`)
    await exec('set role authenticated')
    const hidden = await db.query<{ count: number }>(`select count(*)::int as count from public.player_locations where user_id = '${A}'`)
    expect(hidden.rows[0]?.count).toBe(0)
    await expect(exec('select private.now()')).rejects.toThrow()
  })

  it('freezes the clock while paused and lets runners win on time', async () => {
    await at('2026-06-01T17:00:00Z')
    await asUser(A)
    const created = await createGame({ headStart: 120, role: 'referee' })
    const code = created.game.code
    await asUser(B)
    await joinCode(code, 'Blair', 'fox')
    await asUser(A)
    await one(`select public.set_member_role(p_code => '${code}', p_member_id => '${created.me.memberId}', p_role => 'referee') as result`)
    const blair = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const runner = blair.members.find((member) => member.nickname === 'Blair')
    await one(
      `select public.set_member_role(p_code => '${code}', p_member_id => '${runner?.memberId}', p_role => 'hunter') as result`,
    )
    await one(
      `select public.set_member_role(p_code => '${code}', p_member_id => '${created.me.memberId}', p_role => 'runner') as result`,
    )
    // Host is the only runner and Blair is the hunter. That satisfies 1 and 1.
    const started = parseState(await one(`select public.start_game(p_code => '${code}') as result`))
    expect(started.game.phase).toBe('head_start')
    expect(started.game.remainingMs).toBeGreaterThan(110_000)

    await asUser(B)
    const paused = parseState(await one(`select public.pause_game(p_code => '${code}', p_reason => 'safety') as result`))
    expect(paused.game.phase).toBe('paused')
    expect(paused.game.timerFrozen).toBe(true)
    const frozen = paused.game.remainingMs

    await at('2026-06-01T17:20:00Z')
    await asUser(A)
    const still = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(still.game.phase).toBe('paused')
    expect(still.game.remainingMs).toBe(frozen)
    expect(still.game.pausedByNickname).toBe('Blair')

    const resumed = parseState(await one(`select public.resume_game(p_code => '${code}') as result`))
    expect(resumed.game.phase).toBe('head_start')
    expect(resumed.game.remainingMs).toBeGreaterThan(110_000)

    await at('2026-06-01T17:22:05Z')
    const live = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(live.game.phase).toBe('active')
    await at('2026-06-01T17:28:00Z')
    const finished = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(finished.game.phase).toBe('finished')
    expect(finished.game.winner).toBe('runners')
  })

  it('turns a confirmed tag into a hunter in infection mode', async () => {
    await at('2026-06-01T18:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', jailbreak: true })
    const code = created.game.code
    expect(created.game.jailbreakEnabled).toBe(false)
    await asUser(B)
    const blair = parseState(await joinCode(code, 'Blair', 'fox'))
    await locate(code, 42.12, -88, '2026-06-01T18:00:00Z')
    await asUser(A)
    await locate(code, 42.12, -88, '2026-06-01T18:00:00Z')
    await one(`select public.start_game(p_code => '${code}') as result`)
    await locate(code, 42.123456, -88, '2026-06-01T18:00:00Z')
    await asUser(B)
    await locate(code, 42.1235, -88, '2026-06-01T18:00:00Z')
    await asUser(A)
    await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'infect-001') as result`)
    await asUser(B)
    const view = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const infected = parseState(
      await one(
        `select public.respond_tag(p_code => '${code}', p_tag_id => '${view.pendingTags[0]?.id}', p_decision => 'accept') as result`,
      ),
    )
    expect(infected.me.role).toBe('hunter')
    expect(infected.game.winner).toBe('hunters')
    await expect(one(`select public.start_jailbreak(p_code => '${code}') as result`)).rejects.toThrow(/not available/i)
  })

  it('requires host approval after the hunt starts and rotates a rematch', async () => {
    await at('2026-06-01T19:00:00Z')
    await asUser(A)
    const created = await createGame()
    const code = created.game.code
    await asUser(B)
    await joinCode(code, 'Blair', 'fox')
    await asUser(A)
    await one(`select public.start_game(p_code => '${code}') as result`)
    await asUser(D)
    const pending = await joinCode(code, 'Drew', 'stag')
    expect(pending).toMatchObject({ pending: true, code })
    await asUser(A)
    const hostView = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const requestId = hostView.joinRequests[0]?.id
    const approved = parseState(await one(`select public.approve_join(p_code => '${code}', p_request_id => '${requestId}') as result`))
    expect(approved.members.some((member) => member.nickname === 'Drew')).toBe(true)

    const ended = parseState(await one(`select public.end_game(p_code => '${code}') as result`))
    expect(ended.game.phase).toBe('cancelled')
    const rematch = parseState(await one(`select public.create_rematch(p_code => '${code}') as result`))
    expect(rematch.game.code).not.toBe(code)
    expect(rematch.game.phase).toBe('lobby')
    const alex = rematch.members.find((member) => member.nickname === 'Alex')
    expect(alex?.role).toBe('runner')
    expect(rematch.members.filter((member) => member.role === 'hunter')).toHaveLength(1)
  })

  it('reads the roster and the other room without recursive policies', async () => {
    await at('2026-06-01T20:00:00Z')
    await asUser(A)
    const created = await createGame()
    const gameId = created.game.id
    await asUser(B)
    await joinCode(created.game.code, 'Blair', 'fox')
    await asUser(A)
    const roster = await db.query<{ nickname: string }>(
      `select nickname from public.game_members where game_id = '${gameId}' order by nickname`,
    )
    expect(roster.rows.map((row) => row.nickname)).toEqual(['Alex', 'Blair'])
    await db.query(`select id from public.games`)
    await db.query(`select id from public.game_members`)
    await one(`select public.start_game(p_code => '${created.game.code}') as result`)
    await at('2026-06-01T20:00:05Z')
    await asUser(B)
    await locate(created.game.code, 42.12, -88, '2026-06-01T20:00:05Z')
    await at('2026-06-01T20:00:30Z')
    await asUser(A)
    const pinged = parseState(await one(`select public.get_game_state(p_code => '${created.game.code}') as result`))
    expect(pinged.reveals.length).toBeGreaterThan(0)
    const hunterPings = await db.query(`select id from public.ping_reveals where game_id = '${gameId}'`)
    expect(hunterPings.rows.length).toBeGreaterThan(0)
    await asUser(B)
    const visibleGame = await db.query<{ id: string }>(`select id from public.games where id = '${gameId}'`)
    expect(visibleGame.rows).toHaveLength(1)
    const runnerPings = await db.query(`select id from public.ping_reveals where game_id = '${gameId}'`)
    expect(runnerPings.rows).toHaveLength(0)

    await asUser(C)
    const other = await createGame()
    await asUser(A)
    const foreignGame = await db.query(`select id from public.games where id = '${other.game.id}'`)
    const foreignMembers = await db.query(`select id from public.game_members where game_id = '${other.game.id}'`)
    expect(foreignGame.rows).toHaveLength(0)
    expect(foreignMembers.rows).toHaveLength(0)
    await expect(one(`select public.get_game_state(p_code => '${other.game.code}') as result`)).rejects.toThrow(/not in this game/i)
  })

  it('shows live runners only to hunters after the head start', async () => {
    await at('2026-06-02T12:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 60, hunters: 1, maxPlayers: 10 })
    const code = created.game.code
    expect(created.game.mode).toBe('infection')
    expect(created.game.jailbreakEnabled).toBe(false)
    await asUser(B)
    const blair = parseState(await joinCode(code, 'Blair', 'fox'))
    await asUser(C)
    await joinCode(code, 'Casey', 'hawk')
    await locate(code, 42.12, -88, '2026-06-02T12:00:00Z')
    await asUser(B)
    await locate(code, 42.12, -88, '2026-06-02T12:00:00Z')
    await asUser(A)
    await locate(code, 42.12, -88, '2026-06-02T12:00:00Z')
    await one(`select public.start_game(p_code => '${code}') as result`)
    await locate(code, 42.111111, -88, '2026-06-02T12:00:00Z')
    await asUser(B)
    await locate(code, 42.1235, -88, '2026-06-02T12:00:00Z')
    await asUser(C)
    await locate(code, 42.124, -88, '2026-06-02T12:00:00Z')

    await asUser(A)
    const hidden = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(hidden.game.phase).toBe('head_start')
    expect(JSON.stringify(hidden.tracks ?? [])).not.toContain('42.1235')
    expect(JSON.stringify(hidden.reveals)).not.toContain('42.1235')
    await asUser(B)
    const runnerHead = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(JSON.stringify(runnerHead)).not.toContain('42.111111')
    expect(runnerHead.teammates.some((mate) => mate.nickname === 'Casey')).toBe(true)
    expect(runnerHead.teammates.every((mate) => mate.role === 'runner')).toBe(true)

    await at('2026-06-02T12:01:05Z')
    await asUser(A)
    await locate(code, 42.111111, -88, '2026-06-02T12:01:05Z')
    await asUser(B)
    await locate(code, 42.1235, -88, '2026-06-02T12:01:05Z')
    await asUser(C)
    await locate(code, 42.124, -88, '2026-06-02T12:01:05Z')
    await asUser(A)
    const live = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(live.game.phase).toBe('active')
    const blairTrack = live.tracks?.find((track) => track.nickname === 'Blair')
    const caseyTrack = live.tracks?.find((track) => track.nickname === 'Casey')
    expect(blairTrack?.lat).toBeCloseTo(42.1235, 4)
    expect(caseyTrack?.lat).toBeCloseTo(42.124, 4)
    expect(blairTrack?.stale).toBe(false)
    expect(live.reveals).toEqual([])

    await locate(code, 42.1235, -88, '2026-06-02T12:01:05Z')
    await asUser(B)
    await locate(code, 42.12352, -88, '2026-06-02T12:01:05Z')
    await asUser(C)
    await locate(code, 42.12354, -88, '2026-06-02T12:01:05Z')
    await asUser(A)
    await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'live-infect-1') as result`)
    await asUser(B)
    const pending = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(JSON.stringify(pending)).not.toContain('42.111111')
    const infected = parseState(
      await one(`select public.respond_tag(p_code => '${code}', p_tag_id => '${pending.pendingTags[0]?.id}', p_decision => 'accept') as result`),
    )
    expect(infected.me.role).toBe('hunter')
    expect(infected.game.phase).toBe('active')
    expect(infected.stats.hunters).toBe(2)
    expect(infected.stats.survivingRunners).toBe(1)
    expect(infected.tracks?.some((track) => track.nickname === 'Casey' && Math.abs(track.lat - 42.12354) < 0.0001)).toBe(true)
    expect(infected.reveals).toEqual([])

    await asUser(A)
    const hostAfter = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(hostAfter.stats.hunters).toBe(2)
    expect(hostAfter.stats.survivingRunners).toBe(1)
    expect(hostAfter.tracks?.some((track) => track.role === 'hunter')).toBe(false)

    const casey = hostAfter.members.find((member) => member.nickname === 'Casey')
    await at('2026-06-02T12:01:30Z')
    await locate(code, 42.1235, -88, '2026-06-02T12:01:30Z')
    await asUser(C)
    await locate(code, 42.12354, -88, '2026-06-02T12:01:30Z')
    await asUser(A)
    await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${casey?.memberId}', p_key => 'live-infect-2') as result`)
    await asUser(C)
    const caseyView = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(JSON.stringify(caseyView)).not.toContain('42.111111')
    const closed = parseState(
      await one(`select public.respond_tag(p_code => '${code}', p_tag_id => '${caseyView.pendingTags[0]?.id}', p_decision => 'accept') as result`),
    )
    expect(closed.game.phase).toBe('finished')
    expect(closed.game.winner).toBe('hunters')
    expect(closed.stats.survivingRunners).toBe(0)
    expect(closed.tracks ?? []).toEqual([])
    expect(closed.teammates).toEqual([])
  })

  it('lets runners win when the infection timer expires', async () => {
    await at('2026-06-02T13:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 0, duration: 300 })
    const code = created.game.code
    await asUser(B)
    await joinCode(code, 'Blair', 'fox')
    await locate(code, 42.12, -88, '2026-06-02T13:00:00Z')
    await asUser(A)
    await locate(code, 42.12, -88, '2026-06-02T13:00:00Z')
    await one(`select public.start_game(p_code => '${code}') as result`)
    await at('2026-06-02T13:05:05Z')
    const finished = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(finished.game.phase).toBe('finished')
    expect(finished.game.winner).toBe('runners')
    expect(finished.tracks ?? []).toEqual([])
  })

  it('keeps a disputed infection tag visible to the host', async () => {
    await at('2026-06-02T14:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 0 })
    const code = created.game.code
    await asUser(B)
    const blair = parseState(await joinCode(code, 'Blair', 'fox'))
    await locate(code, 42.12, -88, '2026-06-02T14:00:00Z')
    await asUser(A)
    await locate(code, 42.12, -88, '2026-06-02T14:00:00Z')
    await one(`select public.start_game(p_code => '${code}') as result`)
    await locate(code, 42.12, -88, '2026-06-02T14:00:00Z')
    await asUser(B)
    await locate(code, 42.12002, -88, '2026-06-02T14:00:00Z')
    await asUser(A)
    await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'dispute-1') as result`)
    await asUser(B)
    const view = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const disputed = parseState(
      await one(`select public.respond_tag(p_code => '${code}', p_tag_id => '${view.pendingTags[0]?.id}', p_decision => 'dispute') as result`),
    )
    expect(disputed.me.role).toBe('runner')
    await asUser(A)
    const host = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(host.pendingTags.some((tag) => tag.status === 'disputed' && tag.runnerNickname === 'Blair')).toBe(true)
    expect(host.stats.survivingRunners).toBe(1)
  })

  it('isolates live tracks across rooms and filters thirty players', async () => {
    await at('2026-06-02T15:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 0, hunters: 1, maxPlayers: 50 })
    const code = created.game.code
    const ids: string[] = []
    for (let index = 0; index < 29; index += 1) {
      const id = `10000000-0000-4000-8000-${String(index).padStart(12, '0')}`
      ids.push(id)
      await exec('reset role')
      await exec(`insert into auth.users (id) values ('${id}') on conflict do nothing`)
      await asUser(id)
      await joinCode(code, `Runner${String(index).padStart(2, '0')}`, 'wolf')
      await locate(code, 42.121 + index * 0.0001, -88, '2026-06-02T15:00:00Z')
    }
    await asUser(A)
    await locate(code, 42.12, -88, '2026-06-02T15:00:00Z')
    await one(`select public.start_game(p_code => '${code}') as result`)
    await locate(code, 42.111111, -88, '2026-06-02T15:00:00Z')
    const hunter = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(hunter.tracks).toHaveLength(29)
    expect(hunter.stats.survivingRunners).toBe(29)
    expect(hunter.stats.hunters).toBe(1)
    expect(hunter.tracks?.every((track) => track.role === 'runner')).toBe(true)

    await asUser(ids[0]!)
    const runner = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(JSON.stringify(runner)).not.toContain('42.111111')
    expect(runner.teammates.every((mate) => mate.role === 'runner')).toBe(true)
    expect((runner.tracks ?? []).every((track) => track.role === 'runner')).toBe(true)

    await asUser(C)
    const other = await createGame({ mode: 'infection', headStart: 0 })
    await asUser(A)
    await expect(one(`select public.get_game_state(p_code => '${other.game.code}') as result`)).rejects.toThrow(/not in this game/i)
    const foreign = JSON.stringify(hunter)
    expect(foreign).not.toContain(other.game.code)
  })

  it('rejects a stale fix and keeps a newer position', async () => {
    await at('2026-06-03T10:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'classic', headStart: 0 })
    const code = created.game.code
    await asUser(B)
    await joinCode(code, 'Blair', 'fox')
    await asUser(A)
    await locate(code, 42.2, -88, '2026-06-03T10:00:00Z')
    await expect(locate(code, 42.9, -88, '2026-06-03T09:59:00Z')).rejects.toThrow(/stale/i)
    const kept = await locate(code, 42.25, -88, '2026-06-03T09:59:50Z')
    expect(kept.me.myLat).toBeCloseTo(42.2, 4)
    const moved = await locate(code, 42.21, -88, '2026-06-03T10:00:00Z')
    expect(moved.me.myLat).toBeCloseTo(42.21, 4)
  })

  it('refuses to start an infection match until every player has a fresh fix', async () => {
    await at('2026-06-03T11:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 0 })
    const code = created.game.code
    await asUser(B)
    await joinCode(code, 'Blair', 'fox')
    await asUser(A)
    await expect(one(`select public.start_game(p_code => '${code}') as result`)).rejects.toThrow(/fresh GPS/i)
    await locate(code, 42.12, -88, '2026-06-03T11:00:00Z')
    await asUser(B)
    await locate(code, 42.12002, -88, '2026-06-03T11:00:00Z')
    await asUser(A)
    const started = parseState(await one(`select public.start_game(p_code => '${code}') as result`))
    expect(started.game.phase).toBe('active')
  })

  it('sends a weak GPS tag to the host and cancels the other hunter request', async () => {
    await at('2026-06-03T12:00:00Z')
    await asUser(A)
    const created = await createGame({ mode: 'infection', headStart: 0, hunters: 2, maxPlayers: 10 })
    const code = created.game.code
    await asUser(B)
    const blair = parseState(await joinCode(code, 'Blair', 'fox'))
    await locate(code, 42.12, -88, '2026-06-03T12:00:00Z')
    await asUser(C)
    await joinCode(code, 'Casey', 'hawk')
    await locate(code, 42.12001, -88, '2026-06-03T12:00:00Z')
    await asUser(A)
    await locate(code, 42.12002, -88, '2026-06-03T12:00:00Z')
    const roster = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const casey = roster.members.find((member) => member.nickname === 'Casey')
    await one(`select public.set_member_role(p_code => '${code}', p_member_id => '${casey?.memberId}', p_role => 'hunter') as result`)
    await one(`select public.start_game(p_code => '${code}') as result`)
    await at('2026-06-03T12:00:05Z')
    await locate(code, 42.12002, -88, '2026-06-03T12:00:05Z', 80)
    await asUser(B)
    await locate(code, 42.12, -88, '2026-06-03T12:00:05Z', 80)
    await asUser(A)
    const review = parseState(
      await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'weak-gps-1') as result`),
    )
    expect(review.pendingTags.some((tag) => tag.status === 'disputed' && tag.runnerNickname === 'Blair')).toBe(true)
    expect(review.members.find((member) => member.nickname === 'Blair')?.role).toBe('runner')

    await at('2026-06-03T12:00:10Z')
    await locate(code, 42.12002, -88, '2026-06-03T12:00:10Z')
    await asUser(C)
    await locate(code, 42.12001, -88, '2026-06-03T12:00:10Z')
    await asUser(B)
    await locate(code, 42.12002, -88, '2026-06-03T12:00:10Z')
    await asUser(C)
    await one(`select public.request_tag(p_code => '${code}', p_runner_id => '${blair.me.memberId}', p_key => 'second-hunter') as result`)
    await asUser(A)
    const open = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const reviewId = open.pendingTags.find((tag) => tag.status === 'disputed')?.id
    const confirmed = parseState(await one(`select public.resolve_tag(p_code => '${code}', p_tag_id => '${reviewId}', p_decision => 'confirm') as result`))
    expect(confirmed.members.find((member) => member.nickname === 'Blair')?.role).toBe('hunter')
    expect(confirmed.pendingTags.filter((tag) => tag.runnerNickname === 'Blair')).toEqual([])
  })
})
