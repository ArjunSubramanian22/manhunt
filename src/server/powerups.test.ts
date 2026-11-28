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
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const SITE = { lat: 42.125, lng: -88 }

let db: PGlite

function parseState(value: unknown): GameState {
  const parsed = gameStateSchema.safeParse(value)
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`).join('\n')
    throw new Error(`${details}\n${JSON.stringify(value).slice(0, 500)}`)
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
    if (!row) throw new Error(`No row: ${sql.slice(0, 160)}`)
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

async function createRoom() {
  await exec(`select set_config('hunt.allow_classic', 'on', false)`)
  return parseState(
    await one(
      `select public.create_game(
        p_nickname => 'Alex', p_avatar => 'wolf', p_mode => 'classic', p_role => 'hunter',
        p_center_lat => 42.12, p_center_lng => -88, p_radius_m => 1000,
        p_jail_lat => 42.12022, p_jail_lng => -88, p_hunter_count => 1, p_max_players => 10,
        p_head_start_seconds => 0, p_duration_seconds => 1200, p_ping_interval_seconds => 30,
        p_ping_radius_m => 35, p_jailbreak_enabled => true, p_jailbreak_hold_seconds => 5, p_agree => true
      ) as result`,
    ),
  )
}

function options(code: string, extra?: { ping?: string; enabled?: boolean }) {
  return `select public.configure_match_options(
    p_code => '${code}',
    p_powerups_enabled => ${extra?.enabled === false ? 'false' : 'true'},
    p_sites => '[{"lat": ${SITE.lat}, "lng": ${SITE.lng}, "safe": "true"}]'::jsonb,
    p_ping_start => '${extra?.ping ?? 'default'}',
    p_ping_start_minutes => 3,
    p_ping_start_captures => 1,
    p_first_after_seconds => 60,
    p_check_seconds => 60,
    p_spawn_percent => 70,
    p_min_gap_seconds => 60,
    p_max_on_map => 3,
    p_ttl_seconds => 120,
    p_collect_radius_m => 15,
    p_max_uses => 3
  ) as result`
}

async function openPickup(kind: string) {
  await exec('reset role')
  return one<string>(`select id as result from public.powerup_pickups where kind = '${kind}' and collected_at is null order by spawned_at desc limit 1`)
}

async function plant(code: string, kind: string) {
  await exec('reset role')
  await exec(`
    insert into public.powerup_pickups (game_id, site_id, kind, spawned_at, expires_at)
    select g.id, s.id, '${kind}', private.now(), private.now() + interval '2 minutes'
    from public.games g
    join public.powerup_sites s on s.game_id = g.id
    where g.code = '${code}'
    limit 1
  `)
}

beforeAll(async () => {
  db = new PGlite()
  await db.waitReady
  await exec(`
    create schema if not exists auth;
    create table if not exists auth.users (id uuid primary key);
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('app.user_id', true), '')::uuid;
    $$;
    do $$ begin
      if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
    end $$;
    grant authenticated to current_user;
    grant anon to current_user;
    grant usage on schema auth to authenticated, anon, public;
    grant execute on function auth.uid() to authenticated, anon, public;
  `)
  for (const file of ['0001_schema.sql', '0002_engine.sql', '0003_api.sql', '0004_security.sql', '0005_members_rls.sql', '0006_powerups.sql', '0007_tag_expiry_message.sql', '0008_infection_live.sql', '0009_reliability.sql', '0010_location_lock_order.sql']) {
    await exec(readFileSync(path.join(ROOT, 'supabase/migrations', file), 'utf8'))
  }
  await exec(`insert into auth.users (id) values ('${A}'), ('${B}'), ('${C}')`)
  await exec(`select set_config('hunt.allow_time_override', 'on', false)`)
}, 120000)

afterAll(async () => {
  await db.close()
})

beforeEach(async () => {
  await exec('reset role')
  await exec('delete from private.rate_limits')
})

describe('optional power-ups stay out of the default match', () => {
  it('keeps the standard ping when the host does not enable modifiers', async () => {
    await at('2026-07-01T12:00:00Z')
    await asUser(A)
    const created = await createRoom()
    expect(created.game.powerupsEnabled).toBe(false)
    expect(created.game.pingStart).toBe('default')
    await asUser(B)
    await one(`select public.join_game(p_code => '${created.game.code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await asUser(A)
    await one(`select public.start_game(p_code => '${created.game.code}') as result`)
    await one(
      `select public.update_location(p_code => '${created.game.code}', p_lat => 42.123, p_lng => -88, p_accuracy => 5, p_recorded_at => '2026-07-01T12:00:00Z') as result`,
    )
    const hunter = parseState(await one(`select public.get_game_state(p_code => '${created.game.code}') as result`))
    expect(hunter.game.phase).toBe('active')
    expect(hunter.pickups ?? []).toHaveLength(0)
    expect(hunter.inventory?.kind ?? null).toBeNull()
  })
})

describe('power-up authority', () => {
  it('rejects unsafe sites, the wrong player, stale gps, a second collect, and a paused or finished match', async () => {
    await at('2026-07-01T13:00:00Z')
    await asUser(A)
    const created = await createRoom()
    const code = created.game.code
    await expect(one(options(code).replace('42.125', '42.2'))).rejects.toThrow(/boundary/i)
    await expect(one(options(code).replace('42.125', '42.12022'))).rejects.toThrow(/jail/i)
    await asUser(B)
    await one(`select public.join_game(p_code => '${code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await expect(one(options(code))).rejects.toThrow(/host/i)
    await asUser(A)
    await one(options(code))
    await asUser(B)
    await one(`select public.join_game(p_code => '${code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await asUser(A)
    await one(`select public.start_game(p_code => '${code}') as result`)
    await plant(code, 'ghost')
    const hunterPickup = await openPickup('ghost')
    await asUser(A)
    await expect(
      one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${hunterPickup}', p_key => 'hunter-collect-1') as result`),
    ).rejects.toThrow(/runner/i)

    await asUser(B)
    await expect(
      one(
        `select public.collect_powerup(p_code => '${code}', p_pickup_id => '${hunterPickup}', p_key => 'stale-collect-1') as result`,
      ),
    ).rejects.toThrow(/fresh/i)

    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T13:00:00Z') as result`,
    )
    const collected = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(collected.pickups?.length).toBe(1)
    const pickupId = collected.pickups?.[0]?.id
    const held = parseState(
      await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${pickupId}', p_key => 'runner-collect-1') as result`),
    )
    expect(held.inventory?.kind).toBe('ghost')
    await expect(
      one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${pickupId}', p_key => 'runner-collect-2') as result`),
    ).rejects.toThrow(/gone/i)
    const replay = parseState(
      await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${pickupId}', p_key => 'runner-collect-1') as result`),
    )
    expect(replay.inventory?.kind).toBe('ghost')

    await asUser(A)
    await one(`select public.pause_game(p_code => '${code}', p_reason => 'safety') as result`)
    await plant(code, 'decoy')
    const pausedPickup = await openPickup('decoy')
    await asUser(B)
    await expect(
      one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${pausedPickup}', p_key => 'paused-collect') as result`),
    ).rejects.toThrow(/not available/i)

    await asUser(A)
    await one(`select public.end_game(p_code => '${code}') as result`)
    await asUser(B)
    await expect(one(`select public.activate_powerup(p_code => '${code}', p_key => 'after-end') as result`)).rejects.toThrow(/not available/i)
  })

  it('keeps a ghost from publishing a new true point and keeps a decoy away from it', async () => {
    await at('2026-07-01T14:00:00Z')
    await asUser(A)
    const created = await createRoom()
    const code = created.game.code
    await one(options(code))
    await asUser(B)
    await one(`select public.join_game(p_code => '${code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await asUser(A)
    await one(`select public.start_game(p_code => '${code}') as result`)
    await asUser(B)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T14:00:00Z') as result`,
    )
    await at('2026-07-01T14:00:30Z')
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T14:00:30Z') as result`,
    )
    await asUser(A)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.121, p_lng => -88.001, p_accuracy => 5, p_recorded_at => '2026-07-01T14:00:30Z') as result`,
    )
    const first = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const original = first.reveals.find((reveal) => reveal.nickname === 'Blair')
    expect(original).toBeTruthy()
    await plant(code, 'ghost')
    await asUser(B)
    const stocked = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const pickupId = stocked.pickups?.find((pickup) => pickup.kind === 'ghost')?.id
    expect(pickupId).toBeTruthy()
    await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${pickupId}', p_key => 'ghost-collect') as result`)
    await one(`select public.activate_powerup(p_code => '${code}', p_key => 'ghost-use') as result`)
    await at('2026-07-01T14:01:00Z')
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.126, p_lng => -88.001, p_accuracy => 5, p_recorded_at => '2026-07-01T14:01:00Z') as result`,
    )
    await asUser(A)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.121, p_lng => -88.001, p_accuracy => 5, p_recorded_at => '2026-07-01T14:01:00Z') as result`,
    )
    const ghosted = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const hidden = ghosted.reveals.find((reveal) => reveal.nickname === 'Blair')
    expect(hidden?.centerLat).toBe(original?.centerLat)
    expect(hidden?.centerLng).toBe(original?.centerLng)

    await plant(code, 'decoy')
    await asUser(B)
    const decoyStock = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const decoyId = decoyStock.pickups?.find((pickup) => pickup.kind === 'decoy')?.id
    expect(decoyId).toBeTruthy()
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T14:01:00Z') as result`,
    )
    await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${decoyId}', p_key => 'decoy-collect') as result`)
    await one(`select public.activate_powerup(p_code => '${code}', p_key => 'decoy-use') as result`)
    const before = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const pingAt = before.game.nextPingAt
    await at('2026-07-01T14:01:30Z')
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T14:01:30Z') as result`,
    )
    await asUser(A)
    const after = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const decoy = after.reveals.find((reveal) => reveal.nickname === 'Blair')
    expect(decoy).toBeTruthy()
    expect(haversineMeters(SITE.lat, SITE.lng, decoy?.centerLat ?? 0, decoy?.centerLng ?? 0)).toBeGreaterThan(60)
    expect(after.game.nextPingAt).not.toBe(pingAt)
  })

  it('does not resample recon and does not reset the ping clock for expose', async () => {
    await at('2026-07-01T15:00:00Z')
    await asUser(A)
    const created = await createRoom()
    const code = created.game.code
    await one(options(code))
    await asUser(B)
    await one(`select public.join_game(p_code => '${code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await asUser(A)
    await one(`select public.start_game(p_code => '${code}') as result`)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.121, p_lng => -88, p_accuracy => 5, p_recorded_at => '2026-07-01T15:00:00Z') as result`,
    )
    await plant(code, 'recon')
    await asUser(B)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T15:00:00Z') as result`,
    )
    const reconStock = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const reconId = reconStock.pickups?.find((pickup) => pickup.kind === 'recon')?.id
    expect(reconId).toBeTruthy()
    await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${reconId}', p_key => 'recon-collect') as result`)
    const first = parseState(await one(`select public.activate_powerup(p_code => '${code}', p_key => 'recon-key') as result`))
    const second = parseState(await one(`select public.activate_powerup(p_code => '${code}', p_key => 'recon-key') as result`))
    expect(second.recon).toEqual(first.recon)
    expect(second.inventory?.usesSpent).toBe(1)

    await plant(code, 'expose')
    await asUser(A)
    const clock = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    await one(
      `select public.update_location(p_code => '${code}', p_lat => ${SITE.lat}, p_lng => ${SITE.lng}, p_accuracy => 5, p_recorded_at => '2026-07-01T15:00:00Z') as result`,
    )
    const exposeStock = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    const exposeId = exposeStock.pickups?.find((pickup) => pickup.kind === 'expose')?.id
    expect(exposeId).toBeTruthy()
    await one(`select public.collect_powerup(p_code => '${code}', p_pickup_id => '${exposeId}', p_key => 'expose-collect') as result`)
    const exposed = parseState(await one(`select public.activate_powerup(p_code => '${code}', p_key => 'expose-key') as result`))
    expect(exposed.game.nextPingAt).toBe(clock.game.nextPingAt)
    const extra = exposed.reveals.find((reveal) => reveal.source === 'expose')
    expect(extra).toBeTruthy()
    expect(haversineMeters(SITE.lat, SITE.lng, extra?.centerLat ?? SITE.lat, extra?.centerLng ?? SITE.lng)).toBeGreaterThan(4)
  })

  it('waits for a confirmed capture before the first reveal and ignores another room', async () => {
    await at('2026-07-01T16:00:00Z')
    await asUser(A)
    const created = await createRoom()
    const code = created.game.code
    await one(options(code, { ping: 'after_captures' }))
    await asUser(B)
    await one(`select public.join_game(p_code => '${code}', p_nickname => 'Blair', p_avatar => 'fox', p_agree => true) as result`)
    await asUser(A)
    const started = parseState(await one(`select public.start_game(p_code => '${code}') as result`))
    expect(started.game.revealsOpen).toBe(false)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.121, p_lng => -88, p_accuracy => 5, p_recorded_at => '2026-07-01T16:00:00Z') as result`,
    )
    await asUser(B)
    await one(
      `select public.update_location(p_code => '${code}', p_lat => 42.1211, p_lng => -88, p_accuracy => 5, p_recorded_at => '2026-07-01T16:00:00Z') as result`,
    )
    await asUser(A)
    const quiet = parseState(await one(`select public.get_game_state(p_code => '${code}') as result`))
    expect(quiet.reveals).toHaveLength(0)
    const other = await createRoom()
    await expect(
      one(`select public.collect_powerup(p_code => '${other.game.code}', p_pickup_id => '99999999-9999-4999-8999-999999999999', p_key => 'cross-room-key') as result`),
    ).rejects.toThrow(/not in this game|not available/i)
  })
})
