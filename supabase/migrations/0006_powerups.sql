-- Optional power-ups and the first-reveal schedule.
-- Run this file only on a database that already has 0001 through 0005.
-- Do not re-run those files. Do not run this against production until it is reviewed.
-- Power-ups are off unless a host turns them on. Replay recording is not included.

alter table public.games
  add column powerups_enabled boolean not null default false,
  add column powerup_first_after_seconds integer not null default 180,
  add column powerup_check_seconds integer not null default 60,
  add column powerup_spawn_percent integer not null default 40,
  add column powerup_min_gap_seconds integer not null default 90,
  add column powerup_max_on_map integer not null default 3,
  add column powerup_ttl_seconds integer not null default 120,
  add column powerup_collect_radius_m integer not null default 15,
  add column powerup_max_uses integer not null default 3,
  add column ping_start text not null default 'default',
  add column ping_start_minutes integer not null default 1,
  add column ping_start_captures integer not null default 1,
  add column hunt_started_at timestamptz,
  add column active_paused_ms bigint not null default 0,
  add column next_powerup_check_at timestamptz,
  add column last_powerup_spawn_at timestamptz;

alter table public.games
  add constraint games_ping_start_chk
  check (ping_start in ('default', 'hunters_released', 'after_minutes', 'after_captures'));

alter table public.games
  add constraint games_powerup_bounds_chk
  check (
    powerup_first_after_seconds between 60 and 600
    and powerup_check_seconds between 30 and 180
    and powerup_spawn_percent between 10 and 70
    and powerup_min_gap_seconds between 60 and 300
    and powerup_max_on_map between 1 and 3
    and powerup_ttl_seconds between 60 and 180
    and powerup_collect_radius_m between 10 and 25
    and powerup_max_uses between 1 and 3
    and ping_start_minutes between 1 and 20
    and ping_start_captures between 1 and 15
  );

create table public.powerup_sites (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  confirmed_safe boolean not null,
  created_at timestamptz not null
);

create index powerup_sites_game_idx on public.powerup_sites (game_id);

create table public.powerup_pickups (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  site_id uuid not null references public.powerup_sites (id) on delete cascade,
  kind text not null check (kind in ('decoy', 'recon', 'expose', 'ghost')),
  spawned_at timestamptz not null,
  expires_at timestamptz not null,
  collected_by uuid references public.game_members (id) on delete set null,
  collected_at timestamptz
);

create index powerup_pickups_open_idx on public.powerup_pickups (game_id, expires_at)
  where collected_at is null;

create table public.powerup_slots (
  member_id uuid primary key references public.game_members (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  kind text check (kind is null or kind in ('decoy', 'recon', 'expose', 'ghost')),
  uses_spent integer not null default 0 check (uses_spent >= 0)
);

create table public.powerup_effects (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  member_id uuid not null references public.game_members (id) on delete cascade,
  kind text not null check (kind in ('decoy', 'recon', 'expose', 'ghost')),
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null,
  expires_at timestamptz,
  consumed boolean not null default false
);

create index powerup_effects_member_idx on public.powerup_effects (game_id, member_id, consumed);

create table public.powerup_extra_reveals (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  member_id uuid not null references public.game_members (id) on delete cascade,
  center_lat double precision not null,
  center_lng double precision not null,
  radius_m double precision not null,
  sampled_at timestamptz not null,
  created_at timestamptz not null
);

create table public.powerup_keys (
  game_id uuid not null references public.games (id) on delete cascade,
  idempotency_key text not null,
  member_id uuid not null,
  created_at timestamptz not null,
  primary key (game_id, idempotency_key)
);

alter table public.powerup_sites enable row level security;
alter table public.powerup_sites force row level security;
alter table public.powerup_pickups enable row level security;
alter table public.powerup_pickups force row level security;
alter table public.powerup_slots enable row level security;
alter table public.powerup_slots force row level security;
alter table public.powerup_effects enable row level security;
alter table public.powerup_effects force row level security;
alter table public.powerup_extra_reveals enable row level security;
alter table public.powerup_extra_reveals force row level security;
alter table public.powerup_keys enable row level security;
alter table public.powerup_keys force row level security;

revoke all on table public.powerup_sites from public, anon, authenticated;
revoke all on table public.powerup_pickups from public, anon, authenticated;
revoke all on table public.powerup_slots from public, anon, authenticated;
revoke all on table public.powerup_effects from public, anon, authenticated;
revoke all on table public.powerup_extra_reveals from public, anon, authenticated;
revoke all on table public.powerup_keys from public, anon, authenticated;

create or replace function private.shift_powerup_clock()
returns trigger
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_pause interval;
begin
  if new.phase = 'active' and old.phase in ('lobby', 'head_start') then
    new.hunt_started_at := coalesce(new.updated_at, private.now());
    if old.ping_start = 'after_minutes' then
      new.next_ping_at := new.hunt_started_at + make_interval(mins => old.ping_start_minutes);
    elsif old.ping_start = 'after_captures' then
      new.next_ping_at := null;
    end if;
  end if;

  if old.phase = 'paused' and new.phase = 'active' and old.paused_at is not null then
    v_pause := coalesce(new.updated_at, private.now()) - old.paused_at;
    if old.paused_from_phase = 'active' then
      new.active_paused_ms := coalesce(old.active_paused_ms, 0) + greatest(0, floor(extract(epoch from v_pause) * 1000)::bigint);
    end if;
    if old.next_powerup_check_at is not null then
      new.next_powerup_check_at := old.next_powerup_check_at + v_pause;
    end if;
    if old.last_powerup_spawn_at is not null then
      new.last_powerup_spawn_at := old.last_powerup_spawn_at + v_pause;
    end if;
    if old.ping_start = 'after_captures' and old.ping_cycle = 0 and old.next_ping_at is null then
      new.next_ping_at := null;
    end if;
    update public.powerup_pickups
    set expires_at = expires_at + v_pause
    where game_id = new.id and collected_at is null;
    update public.powerup_effects
    set expires_at = expires_at + v_pause
    where game_id = new.id and consumed = false and expires_at is not null;
  end if;

  if new.phase in ('finished', 'cancelled') and old.phase not in ('finished', 'cancelled') then
    update public.powerup_pickups
    set expires_at = least(expires_at, coalesce(new.finished_at, new.updated_at, private.now()))
    where game_id = new.id and collected_at is null;
    update public.powerup_effects
    set consumed = true,
        expires_at = least(coalesce(expires_at, private.now()), private.now())
    where game_id = new.id and consumed = false;
    update public.powerup_slots
    set kind = null
    where game_id = new.id;
  end if;

  return new;
end;
$fn$;

drop trigger if exists hunt_powerup_clock on public.games;
create trigger hunt_powerup_clock
before update on public.games
for each row
execute function private.shift_powerup_clock();

create or replace function private.maybe_open_pings(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  v_now timestamptz := private.now();
  v_captures integer;
begin
  select * into g from public.games where id = p_game_id for update;
  if not found or g.ping_start <> 'after_captures' or g.phase <> 'active' or g.next_ping_at is not null then
    return;
  end if;
  select count(distinct runner_member_id)::integer
  into v_captures
  from public.tag_requests
  where game_id = p_game_id and status = 'accepted';
  if v_captures >= g.ping_start_captures then
    update public.games
    set next_ping_at = v_now, updated_at = v_now, version = version + 1
    where id = p_game_id and next_ping_at is null;
  end if;
end;
$fn$;

create or replace function private.on_tag_accepted()
returns trigger
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform private.maybe_open_pings(new.game_id);
  end if;
  return new;
end;
$fn$;

drop trigger if exists hunt_tag_opens_pings on public.tag_requests;
create trigger hunt_tag_opens_pings
after update on public.tag_requests
for each row
execute function private.on_tag_accepted();

create or replace function private.tick_powerups(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  v_now timestamptz := private.now();
  v_active double precision;
  v_open integer;
  v_site uuid;
  v_kind text;
begin
  select * into g from public.games where id = p_game_id for update;
  if not found or not g.powerups_enabled or g.phase <> 'active' or g.hunt_started_at is null then
    return;
  end if;

  v_active := extract(epoch from (v_now - g.hunt_started_at)) - (coalesce(g.active_paused_ms, 0) / 1000.0);
  if v_active < g.powerup_first_after_seconds then
    return;
  end if;
  if g.next_powerup_check_at is not null and v_now < g.next_powerup_check_at then
    return;
  end if;

  update public.games
  set next_powerup_check_at = v_now + make_interval(secs => g.powerup_check_seconds),
      updated_at = v_now
  where id = p_game_id;

  if g.last_powerup_spawn_at is not null
     and extract(epoch from (v_now - g.last_powerup_spawn_at)) < g.powerup_min_gap_seconds then
    return;
  end if;

  select count(*)::integer into v_open
  from public.powerup_pickups
  where game_id = p_game_id and collected_at is null and expires_at > v_now;
  if v_open >= g.powerup_max_on_map then
    return;
  end if;
  if random() >= (g.powerup_spawn_percent / 100.0) then
    return;
  end if;

  select s.id into v_site
  from public.powerup_sites s
  where s.game_id = p_game_id
    and s.confirmed_safe
    and private.haversine_m(s.lat, s.lng, g.center_lat, g.center_lng) <= g.radius_m
    and private.haversine_m(s.lat, s.lng, g.jail_lat, g.jail_lng) > g.jail_radius_m
    and not exists (
      select 1 from public.powerup_pickups p
      where p.site_id = s.id and p.collected_at is null and p.expires_at > v_now
    )
  order by random()
  limit 1;
  if v_site is null then
    return;
  end if;

  v_kind := (array['decoy', 'recon', 'expose', 'ghost'])[1 + floor(random() * 4)::integer];
  insert into public.powerup_pickups (game_id, site_id, kind, spawned_at, expires_at)
  values (p_game_id, v_site, v_kind, v_now, v_now + make_interval(secs => g.powerup_ttl_seconds));
  update public.games
  set last_powerup_spawn_at = v_now, updated_at = v_now, version = version + 1
  where id = p_game_id;
  perform private.log_event(p_game_id, 'powerup_spawned', jsonb_build_object('kind', v_kind), null);
end;
$fn$;

create or replace function private.generate_pings(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  rec record;
  v_now timestamptz := private.now();
  v_cycle integer;
  v_dist double precision;
  v_lat double precision;
  v_lng double precision;
  v_radius double precision;
  v_effect_kind text;
  v_effect_id uuid;
  v_payload jsonb;
  v_prev_lat double precision;
  v_prev_lng double precision;
  v_prev_radius double precision;
  v_prev_acc double precision;
  v_prev_at timestamptz;
begin
  select * into g from public.games where id = p_game_id for update;
  if g.phase <> 'active' or g.next_ping_at is null or v_now < g.next_ping_at then
    return;
  end if;
  v_cycle := g.ping_cycle + 1;
  for rec in
    select mem.id, loc.lat, loc.lng, loc.accuracy_m, loc.updated_at
    from public.game_members mem
    join public.player_locations loc on loc.member_id = mem.id
    where mem.game_id = p_game_id
      and mem.role = 'runner'
      and mem.status = 'active'
      and mem.has_left = false
      and loc.accuracy_m <= 80
      and loc.updated_at >= v_now - interval '30 seconds'
  loop
    v_effect_kind := null;
    v_effect_id := null;
    v_payload := null;
    select e.kind, e.id, e.payload
    into v_effect_kind, v_effect_id, v_payload
    from public.powerup_effects e
    where e.game_id = p_game_id
      and e.member_id = rec.id
      and e.consumed = false
      and e.kind in ('ghost', 'decoy')
    order by e.created_at
    limit 1;

    if v_effect_kind = 'ghost' then
      select pr.center_lat, pr.center_lng, pr.radius_m, pr.accuracy_m, pr.sampled_at
      into v_prev_lat, v_prev_lng, v_prev_radius, v_prev_acc, v_prev_at
      from public.ping_reveals pr
      where pr.game_id = p_game_id and pr.member_id = rec.id
      order by pr.ping_cycle desc
      limit 1;
      if v_prev_lat is not null then
        insert into public.ping_reveals (
          game_id, ping_cycle, member_id, center_lat, center_lng, radius_m, accuracy_m, sampled_at, created_at
        ) values (
          p_game_id, v_cycle, rec.id, v_prev_lat, v_prev_lng, v_prev_radius, v_prev_acc, v_prev_at, v_now
        )
        on conflict (game_id, ping_cycle, member_id) do nothing;
      end if;
      update public.powerup_effects set consumed = true where id = v_effect_id;
      continue;
    end if;

    if v_effect_kind = 'decoy' then
      v_lat := (v_payload->>'lat')::double precision;
      v_lng := (v_payload->>'lng')::double precision;
      v_radius := g.ping_radius_m;
      insert into public.ping_reveals (
        game_id, ping_cycle, member_id, center_lat, center_lng, radius_m, accuracy_m, sampled_at, created_at
      ) values (
        p_game_id, v_cycle, rec.id, v_lat, v_lng, v_radius, rec.accuracy_m, v_now, v_now
      )
      on conflict (game_id, ping_cycle, member_id) do nothing;
      update public.powerup_effects set consumed = true where id = v_effect_id;
      continue;
    end if;

    v_dist := greatest(g.ping_radius_m * 0.15, sqrt(random()) * g.ping_radius_m * 0.75);
    select o.lat, o.lng into v_lat, v_lng
    from private.offset_point(rec.lat, rec.lng, v_dist, random() * 360.0) o;
    v_radius := g.ping_radius_m + least(greatest(rec.accuracy_m, 0), 40);
    insert into public.ping_reveals (
      game_id, ping_cycle, member_id, center_lat, center_lng, radius_m, accuracy_m, sampled_at, created_at
    ) values (
      p_game_id, v_cycle, rec.id, v_lat, v_lng, v_radius, rec.accuracy_m, rec.updated_at, v_now
    )
    on conflict (game_id, ping_cycle, member_id) do nothing;
  end loop;

  update public.games
  set ping_cycle = v_cycle,
      last_ping_at = v_now,
      next_ping_at = v_now + make_interval(secs => g.ping_interval_seconds),
      updated_at = v_now,
      version = version + 1
  where id = p_game_id;

  perform private.log_event(p_game_id, 'ping', jsonb_build_object('cycle', v_cycle), null);
end;
$fn$;

create or replace function private.advance(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  v_now timestamptz := private.now();
begin
  if current_setting('hunt.in_advance', true) = '1' then
    return;
  end if;
  perform set_config('hunt.in_advance', '1', true);

  select * into g from public.games where id = p_game_id for update;
  if not found then
    perform set_config('hunt.in_advance', '0', true);
    return;
  end if;

  if g.phase in ('lobby', 'finished', 'cancelled') then
    perform private.mark_connections(g.id);
    perform set_config('hunt.in_advance', '0', true);
    return;
  end if;

  if g.phase = 'head_start' and g.head_start_ends_at is not null and v_now >= g.head_start_ends_at then
    update public.games
    set phase = 'active',
        game_ends_at = v_now + make_interval(secs => g.duration_seconds),
        phase_ends_at = v_now + make_interval(secs => g.duration_seconds),
        next_ping_at = v_now,
        updated_at = v_now,
        version = version + 1
    where id = g.id;
    perform private.log_event(g.id, 'hunt_started', jsonb_build_object('mode', g.mode), null);
    select * into g from public.games where id = g.id;
  end if;

  if g.phase = 'active' then
    perform private.tick_jailbreaks(g.id);
    perform private.expire_tags(g.id);
  end if;

  if g.phase in ('head_start', 'active', 'paused') then
    perform private.update_proximity(g.id);
    perform private.mark_connections(g.id);
  end if;

  if g.phase = 'active' then
    perform private.tick_powerups(g.id);
    perform private.generate_pings(g.id);
    perform private.check_winner(g.id);
  end if;

  perform set_config('hunt.in_advance', '0', true);
end;
$fn$;

create or replace function public.configure_match_options(
  p_code text,
  p_powerups_enabled boolean,
  p_sites jsonb,
  p_ping_start text,
  p_ping_start_minutes integer,
  p_ping_start_captures integer,
  p_first_after_seconds integer,
  p_check_seconds integer,
  p_spawn_percent integer,
  p_min_gap_seconds integer,
  p_max_on_map integer,
  p_ttl_seconds integer,
  p_collect_radius_m integer,
  p_max_uses integer
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  me public.game_members%rowtype;
  v_now timestamptz := private.now();
  v_item jsonb;
  v_lat double precision;
  v_lng double precision;
  v_count integer := 0;
begin
  perform private.assert_rate(v_uid, 'configure_match', 30, 600);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can change match options';
  end if;
  if g.phase <> 'lobby' then
    raise exception 'Match options can only change in the lobby';
  end if;
  if p_ping_start not in ('default', 'hunters_released', 'after_minutes', 'after_captures') then
    raise exception 'Choose a valid first-reveal schedule';
  end if;
  if p_first_after_seconds < 60 or p_first_after_seconds > 600
     or p_check_seconds < 30 or p_check_seconds > 180
     or p_spawn_percent < 10 or p_spawn_percent > 70
     or p_min_gap_seconds < 60 or p_min_gap_seconds > 300
     or p_max_on_map < 1 or p_max_on_map > 3
     or p_ttl_seconds < 60 or p_ttl_seconds > 180
     or p_collect_radius_m < 10 or p_collect_radius_m > 25
     or p_max_uses < 1 or p_max_uses > 3
     or p_ping_start_minutes < 1 or p_ping_start_minutes > 20
     or p_ping_start_captures < 1 or p_ping_start_captures > 15
  then
    raise exception 'One of those match options is outside the allowed range';
  end if;

  if p_sites is not null then
    if jsonb_typeof(p_sites) <> 'array' or jsonb_array_length(p_sites) > 8 then
      raise exception 'Mark at most 8 safe pickup points';
    end if;
    delete from public.powerup_sites where game_id = g.id;
    for v_item in select value from jsonb_array_elements(p_sites)
    loop
      if coalesce(v_item->>'safe', '') <> 'true' then
        raise exception 'Confirm each pickup point is public and safe';
      end if;
      v_lat := (v_item->>'lat')::double precision;
      v_lng := (v_item->>'lng')::double precision;
      if v_lat is null or v_lat <> v_lat or v_lat < -85 or v_lat > 85
         or v_lng is null or v_lng <> v_lng or v_lng < -180 or v_lng > 180
      then
        raise exception 'That pickup point is not a valid location';
      end if;
      if private.haversine_m(v_lat, v_lng, g.center_lat, g.center_lng) > g.radius_m then
        raise exception 'Pickup points have to stay inside the boundary';
      end if;
      if private.haversine_m(v_lat, v_lng, g.jail_lat, g.jail_lng) <= g.jail_radius_m then
        raise exception 'Pickup points cannot be inside the jail';
      end if;
      insert into public.powerup_sites (game_id, lat, lng, confirmed_safe, created_at)
      values (g.id, v_lat, v_lng, true, v_now);
      v_count := v_count + 1;
    end loop;
  end if;

  update public.games
  set powerups_enabled = coalesce(p_powerups_enabled, false),
      ping_start = p_ping_start,
      ping_start_minutes = p_ping_start_minutes,
      ping_start_captures = p_ping_start_captures,
      powerup_first_after_seconds = p_first_after_seconds,
      powerup_check_seconds = p_check_seconds,
      powerup_spawn_percent = p_spawn_percent,
      powerup_min_gap_seconds = p_min_gap_seconds,
      powerup_max_on_map = p_max_on_map,
      powerup_ttl_seconds = p_ttl_seconds,
      powerup_collect_radius_m = p_collect_radius_m,
      powerup_max_uses = p_max_uses,
      updated_at = v_now,
      version = version + 1
  where id = g.id;

  perform private.log_event(
    g.id,
    'options_updated',
    jsonb_build_object(
      'powerups', coalesce(p_powerups_enabled, false),
      'pingStart', p_ping_start,
      'sites', v_count
    ),
    me.id
  );
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.collect_powerup(p_code text, p_pickup_id uuid, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  me public.game_members%rowtype;
  pickup public.powerup_pickups%rowtype;
  slot public.powerup_slots%rowtype;
  loc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_dist double precision;
  v_pad double precision;
begin
  perform private.assert_rate(v_uid, 'collect_powerup', 20, 60);
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 80 then
    raise exception 'That pickup request is not valid';
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if exists (
    select 1 from public.powerup_keys
    where game_id = g.id and idempotency_key = p_key and member_id = me.id
  ) then
    return private.build_state(g.id, v_uid);
  end if;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id for update;
  if not g.powerups_enabled or g.phase <> 'active' then
    raise exception 'Pickups are not available right now';
  end if;

  select * into pickup from public.powerup_pickups where id = p_pickup_id and game_id = g.id for update;
  if not found then
    raise exception 'That pickup is not in this game';
  end if;
  if pickup.collected_at is not null then
    raise exception 'That pickup is already gone';
  end if;
  if pickup.expires_at <= v_now then
    raise exception 'That pickup expired';
  end if;
  if pickup.kind in ('decoy', 'recon', 'ghost') and (me.role <> 'runner' or me.status <> 'active') then
    raise exception 'Only a free runner can carry that power-up';
  end if;
  if pickup.kind = 'expose' and (me.role <> 'hunter' or me.status <> 'active') then
    raise exception 'Only a hunter can carry that power-up';
  end if;

  select * into loc from public.player_locations where member_id = me.id;
  if not found or loc.accuracy_m > 40 or loc.updated_at < v_now - interval '15 seconds' then
    raise exception 'GPS is not fresh enough to collect';
  end if;
  v_pad := least(greatest(loc.accuracy_m, 0), 25);
  v_dist := private.haversine_m(loc.lat, loc.lng, (
    select lat from public.powerup_sites where id = pickup.site_id
  ), (
    select lng from public.powerup_sites where id = pickup.site_id
  ));
  if v_dist > g.powerup_collect_radius_m + v_pad then
    raise exception 'Move closer to the pickup';
  end if;

  insert into public.powerup_slots (member_id, game_id, kind, uses_spent)
  values (me.id, g.id, null, 0)
  on conflict (member_id) do nothing;
  select * into slot from public.powerup_slots where member_id = me.id for update;
  if slot.kind is not null then
    raise exception 'Your inventory slot is full';
  end if;
  if slot.uses_spent >= g.powerup_max_uses then
    raise exception 'You have used every power-up allowed in this match';
  end if;

  update public.powerup_pickups
  set collected_by = me.id, collected_at = v_now
  where id = pickup.id and collected_at is null;
  if not found then
    raise exception 'That pickup is already gone';
  end if;
  update public.powerup_slots set kind = pickup.kind where member_id = me.id;
  insert into public.powerup_keys (game_id, idempotency_key, member_id, created_at)
  values (g.id, p_key, me.id, v_now);
  perform private.log_event(
    g.id,
    'powerup_collected',
    jsonb_build_object('kind', pickup.kind, 'nickname', me.nickname),
    me.id
  );
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.activate_powerup(p_code text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  me public.game_members%rowtype;
  slot public.powerup_slots%rowtype;
  runner_fix public.player_locations%rowtype;
  target record;
  v_now timestamptz := private.now();
  v_lat double precision;
  v_lng double precision;
  v_dist double precision;
  v_tries integer := 0;
  v_ok boolean := false;
  v_radius double precision;
  hunter record;
  v_circles jsonb := '[]'::jsonb;
  v_existing uuid;
begin
  perform private.assert_rate(v_uid, 'activate_powerup', 20, 60);
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 80 then
    raise exception 'That activation request is not valid';
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if exists (
    select 1 from public.powerup_keys
    where game_id = g.id and idempotency_key = p_key and member_id = me.id
  ) then
    return private.build_state(g.id, v_uid);
  end if;
  if not g.powerups_enabled or g.phase <> 'active' then
    raise exception 'Power-ups are not available right now';
  end if;

  select id into v_existing
  from public.powerup_effects
  where game_id = g.id and member_id = me.id and kind = 'recon' and consumed = false and expires_at > v_now
  limit 1;
  if v_existing is not null then
    return private.build_state(g.id, v_uid);
  end if;

  select * into slot from public.powerup_slots where member_id = me.id for update;
  if not found or slot.kind is null then
    raise exception 'You are not holding a power-up';
  end if;
  if slot.uses_spent >= g.powerup_max_uses then
    raise exception 'You have used every power-up allowed in this match';
  end if;

  if slot.kind in ('decoy', 'recon', 'ghost') and (me.role <> 'runner' or me.status <> 'active') then
    raise exception 'That power-up is only for a free runner';
  end if;
  if slot.kind = 'expose' and (me.role <> 'hunter' or me.status <> 'active') then
    raise exception 'That power-up is only for a hunter';
  end if;

  if slot.kind = 'decoy' then
    select * into runner_fix from public.player_locations where member_id = me.id;
    while v_tries < 8 and not v_ok loop
      v_tries := v_tries + 1;
      v_dist := g.radius_m * (0.2 + random() * 0.6);
      select o.lat, o.lng into v_lat, v_lng
      from private.offset_point(g.center_lat, g.center_lng, v_dist, random() * 360.0) o;
      v_ok := private.haversine_m(v_lat, v_lng, g.center_lat, g.center_lng) <= g.radius_m * 0.92
        and private.haversine_m(v_lat, v_lng, g.jail_lat, g.jail_lng) > g.jail_radius_m;
      if runner_fix.lat is not null then
        v_ok := v_ok and private.haversine_m(v_lat, v_lng, runner_fix.lat, runner_fix.lng) >= 70;
      end if;
    end loop;
    if not v_ok then
      select o.lat, o.lng into v_lat, v_lng
      from private.offset_point(g.center_lat, g.center_lng, g.radius_m * 0.5, random() * 360.0) o;
    end if;
    insert into public.powerup_effects (game_id, member_id, kind, payload, created_at, consumed)
    values (g.id, me.id, 'decoy', jsonb_build_object('lat', v_lat, 'lng', v_lng), v_now, false);
  elsif slot.kind = 'ghost' then
    insert into public.powerup_effects (game_id, member_id, kind, payload, created_at, consumed)
    values (g.id, me.id, 'ghost', '{}'::jsonb, v_now, false);
  elsif slot.kind = 'recon' then
    for hunter in
      select mem.nickname, place.lat, place.lng
      from public.game_members mem
      join public.player_locations place on place.member_id = mem.id
      where mem.game_id = g.id
        and mem.role = 'hunter'
        and mem.status = 'active'
        and mem.has_left = false
        and place.accuracy_m <= 80
        and place.updated_at >= v_now - interval '30 seconds'
    loop
      v_dist := 10 + random() * 20;
      select o.lat, o.lng into v_lat, v_lng
      from private.offset_point(hunter.lat, hunter.lng, v_dist, random() * 360.0) o;
      v_radius := greatest(60, g.ping_radius_m);
      v_circles := v_circles || jsonb_build_array(jsonb_build_object(
        'nickname', hunter.nickname,
        'lat', v_lat,
        'lng', v_lng,
        'radiusM', v_radius
      ));
    end loop;
    insert into public.powerup_effects (game_id, member_id, kind, payload, created_at, expires_at, consumed)
    values (
      g.id, me.id, 'recon', jsonb_build_object('circles', v_circles), v_now,
      v_now + interval '15 seconds', false
    );
  else
    select mem.id as member_id, loc.lat, loc.lng, loc.accuracy_m, loc.updated_at, mem.nickname
    into target
    from public.game_members mem
    join public.player_locations loc on loc.member_id = mem.id
    where mem.game_id = g.id
      and mem.role = 'runner'
      and mem.status = 'active'
      and mem.has_left = false
      and loc.accuracy_m <= 80
      and loc.updated_at >= v_now - interval '30 seconds'
    order by random()
    limit 1;
    if target.member_id is null then
      raise exception 'No runner has a fresh fix to expose';
    end if;
    v_dist := greatest(g.ping_radius_m * 0.15, sqrt(random()) * g.ping_radius_m * 0.75);
    select o.lat, o.lng into v_lat, v_lng
    from private.offset_point(target.lat, target.lng, v_dist, random() * 360.0) o;
    v_radius := g.ping_radius_m + least(greatest(target.accuracy_m, 0), 40);
    insert into public.powerup_extra_reveals (game_id, member_id, center_lat, center_lng, radius_m, sampled_at, created_at)
    values (g.id, target.member_id, v_lat, v_lng, v_radius, target.updated_at, v_now);
    insert into public.powerup_effects (game_id, member_id, kind, payload, created_at, consumed)
    values (g.id, me.id, 'expose', jsonb_build_object('nickname', target.nickname), v_now, true);
  end if;

  update public.powerup_slots
  set kind = null, uses_spent = uses_spent + 1
  where member_id = me.id;
  insert into public.powerup_keys (game_id, idempotency_key, member_id, created_at)
  values (g.id, p_key, me.id, v_now);
  perform private.log_event(
    g.id,
    'powerup_activated',
    jsonb_build_object('kind', slot.kind, 'nickname', me.nickname),
    me.id
  );
  return private.build_state(g.id, v_uid);
end;
$fn$;

alter function private.build_state(uuid, uuid) rename to build_state_core;

create or replace function private.build_state(p_game_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  base jsonb;
  g public.games%rowtype;
  me public.game_members%rowtype;
  v_now timestamptz := private.now();
  v_pickups jsonb := '[]'::jsonb;
  v_inventory jsonb;
  v_recon jsonb := 'null'::jsonb;
  v_extra jsonb := '[]'::jsonb;
  v_events jsonb;
  v_kind text;
  v_uses integer := 0;
begin
  base := private.build_state_core(p_game_id, p_user_id);
  select * into g from public.games where id = p_game_id;
  select * into me
  from public.game_members
  where game_id = p_game_id and user_id = p_user_id and has_left = false;

  select s.kind, s.uses_spent into v_kind, v_uses
  from public.powerup_slots s
  where s.member_id = me.id;
  v_inventory := jsonb_build_object(
    'kind', v_kind,
    'usesSpent', coalesce(v_uses, 0),
    'usesMax', g.powerup_max_uses
  );

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id,
    'kind', p.kind,
    'latitude', s.lat,
    'longitude', s.lng,
    'radiusM', g.powerup_collect_radius_m,
    'expiresAt', p.expires_at,
    'remainingMs', greatest(0, floor(extract(epoch from (p.expires_at - v_now)) * 1000)::integer)
  ) order by p.expires_at), '[]'::jsonb)
  into v_pickups
  from public.powerup_pickups p
  join public.powerup_sites s on s.id = p.site_id
  where p.game_id = g.id and p.collected_at is null and p.expires_at > v_now and g.powerups_enabled and g.phase = 'active';

  if me.role = 'runner' then
    select e.payload -> 'circles'
    into v_recon
    from public.powerup_effects e
    where e.game_id = g.id
      and e.member_id = me.id
      and e.kind = 'recon'
      and e.consumed = false
      and e.expires_at > v_now
    order by e.created_at desc
    limit 1;
  end if;

  if me.role = 'hunter' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'memberId', r.id,
      'nickname', r.nickname,
      'centerLat', x.center_lat,
      'centerLng', x.center_lng,
      'radiusM', x.radius_m,
      'accuracyM', 0,
      'sampledAt', x.sampled_at,
      'ageSeconds', greatest(0, floor(extract(epoch from (v_now - x.sampled_at)))::integer),
      'stale', false,
      'source', 'expose'
    )), '[]'::jsonb)
    into v_extra
    from public.powerup_extra_reveals x
    join public.game_members r on r.id = x.member_id
    where x.game_id = g.id and x.created_at >= v_now - interval '3 minutes';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'type', e.event_type,
    'payload', e.payload,
    'actorMemberId', e.actor_member_id,
    'createdAt', e.created_at
  ) order by e.id), '[]'::jsonb)
  into v_events
  from (
    select * from public.game_events
    where game_id = g.id and event_type <> 'ping'
    order by id desc
    limit 60
  ) e;

  return jsonb_set(
    jsonb_set(
      base,
      '{game}',
      (base -> 'game') || jsonb_build_object(
        'powerupsEnabled', g.powerups_enabled,
        'pingStart', g.ping_start,
        'pingStartMinutes', g.ping_start_minutes,
        'pingStartCaptures', g.ping_start_captures,
        'revealsOpen', g.next_ping_at is not null or g.ping_cycle > 0,
        'powerupUsesMax', g.powerup_max_uses,
        'powerupCollectRadiusM', g.powerup_collect_radius_m
      )
    ),
    '{reveals}',
    coalesce(base -> 'reveals', '[]'::jsonb) || coalesce(v_extra, '[]'::jsonb)
  ) || jsonb_build_object(
    'inventory', v_inventory,
    'pickups', coalesce(v_pickups, '[]'::jsonb),
    'recon', coalesce(v_recon, 'null'::jsonb),
    'events', coalesce(v_events, '[]'::jsonb)
  );
end;
$fn$;

revoke all on function public.configure_match_options(text, boolean, jsonb, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.configure_match_options(text, boolean, jsonb, text, integer, integer, integer, integer, integer, integer, integer, integer, integer, integer) to authenticated;
revoke all on function public.collect_powerup(text, uuid, text) from public, anon, authenticated;
grant execute on function public.collect_powerup(text, uuid, text) to authenticated;
revoke all on function public.activate_powerup(text, text) from public, anon, authenticated;
grant execute on function public.activate_powerup(text, text) to authenticated;
revoke all on function private.build_state(uuid, uuid) from public, anon, authenticated;
revoke all on function private.build_state_core(uuid, uuid) from public, anon, authenticated;
revoke all on function private.tick_powerups(uuid) from public, anon, authenticated;
revoke all on function private.maybe_open_pings(uuid) from public, anon, authenticated;
revoke all on function private.shift_powerup_clock() from public, anon, authenticated;
revoke all on function private.on_tag_accepted() from public, anon, authenticated;
