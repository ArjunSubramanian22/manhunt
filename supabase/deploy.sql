-- HUNT database deployment.
-- Generated from supabase/migrations in filename order.
-- Run this entire file once in the Supabase SQL editor on a new project.
-- Regenerate with: npm run migrations:prepare

-- 0001_schema.sql
-- HUNT schema. Run the migrations in filename order on a new Supabase project.
-- Precise coordinates live in player_locations and are not readable by other players.

create schema if not exists private;
revoke all on schema private from public;
revoke all on schema private from anon, authenticated;

create table public.games (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users (id) on delete cascade,
  mode text not null check (mode in ('classic', 'infection')),
  phase text not null default 'lobby' check (phase in ('lobby', 'head_start', 'active', 'paused', 'finished', 'cancelled')),
  center_lat double precision not null check (center_lat >= -85 and center_lat <= 85),
  center_lng double precision not null check (center_lng >= -180 and center_lng <= 180),
  radius_m integer not null check (radius_m between 50 and 1000),
  jail_lat double precision not null check (jail_lat >= -85 and jail_lat <= 85),
  jail_lng double precision not null check (jail_lng >= -180 and jail_lng <= 180),
  jail_radius_m integer not null default 25 check (jail_radius_m between 10 and 80),
  hunter_count integer not null check (hunter_count between 1 and 49),
  max_players integer not null check (max_players between 2 and 50),
  head_start_seconds integer not null check (head_start_seconds between 0 and 600),
  duration_seconds integer not null check (duration_seconds between 300 and 5400),
  ping_interval_seconds integer not null check (ping_interval_seconds between 30 and 180),
  ping_radius_m integer not null check (ping_radius_m between 15 and 100),
  jailbreak_enabled boolean not null,
  jailbreak_hold_seconds integer not null check (jailbreak_hold_seconds between 3 and 20),
  boundary_grace_seconds integer not null default 30,
  tag_distance_m integer not null default 40,
  tag_cooldown_seconds integer not null default 15,
  paused_from_phase text,
  paused_at timestamptz,
  paused_by uuid,
  pause_reason text,
  timer_remaining_ms bigint,
  ping_remaining_ms bigint,
  phase_ends_at timestamptz,
  head_start_ends_at timestamptz,
  game_ends_at timestamptz,
  next_ping_at timestamptz,
  last_ping_at timestamptz,
  ping_cycle integer not null default 0,
  winner text check (winner is null or winner in ('hunters', 'runners')),
  started_at timestamptz,
  finished_at timestamptz,
  rematch_code text,
  played_seconds integer,
  paused_total_ms bigint not null default 0,
  created_at timestamptz not null default clock_timestamp(),
  updated_at timestamptz not null default clock_timestamp(),
  expires_at timestamptz not null,
  version integer not null default 1,
  check (hunter_count < max_players),
  check (mode <> 'infection' or jailbreak_enabled = false)
);

create table public.game_members (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  nickname text not null,
  avatar text not null,
  role text not null check (role in ('hunter', 'runner', 'referee')),
  is_host boolean not null default false,
  status text not null default 'active' check (status in ('active', 'jailed', 'eliminated', 'disconnected')),
  has_left boolean not null default false,
  location_ready boolean not null default false,
  background_ready boolean not null default false,
  outside_since timestamptz,
  proximity text not null default 'unknown' check (proximity in ('safe', 'near', 'warning', 'danger', 'unknown')),
  last_seen_at timestamptz,
  joined_at timestamptz not null default clock_timestamp(),
  unique (game_id, user_id)
);

create unique index game_members_nickname_live_idx
  on public.game_members (game_id, lower(nickname))
  where has_left = false;

create index game_members_user_idx on public.game_members (user_id) where has_left = false;
create index game_members_game_idx on public.game_members (game_id);

create table public.player_locations (
  member_id uuid primary key references public.game_members (id) on delete cascade,
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  lat double precision not null,
  lng double precision not null,
  accuracy_m double precision not null,
  recorded_at timestamptz not null,
  updated_at timestamptz not null
);

create index player_locations_game_idx on public.player_locations (game_id);
create index player_locations_updated_idx on public.player_locations (updated_at);

comment on table public.player_locations is
  'Latest precise fix for each player. Select is limited to the owning user. Opponents read approximate data from RPCs.';

create table public.ping_reveals (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  ping_cycle integer not null,
  member_id uuid not null references public.game_members (id) on delete cascade,
  center_lat double precision not null,
  center_lng double precision not null,
  radius_m double precision not null,
  accuracy_m double precision not null,
  sampled_at timestamptz not null,
  created_at timestamptz not null,
  unique (game_id, ping_cycle, member_id)
);

create index ping_reveals_cycle_idx on public.ping_reveals (game_id, ping_cycle);

create table public.tag_requests (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  hunter_member_id uuid not null references public.game_members (id) on delete cascade,
  runner_member_id uuid not null references public.game_members (id) on delete cascade,
  status text not null check (status in ('pending', 'accepted', 'disputed', 'rejected', 'expired', 'cancelled')),
  distance_m double precision,
  idempotency_key text not null,
  created_at timestamptz not null,
  expires_at timestamptz not null,
  resolved_at timestamptz,
  resolved_by uuid,
  unique (game_id, idempotency_key)
);

create index tag_requests_status_idx on public.tag_requests (game_id, status);
create index tag_requests_hunter_idx on public.tag_requests (hunter_member_id, created_at desc);

create table public.jailbreak_attempts (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  member_id uuid not null references public.game_members (id) on delete cascade,
  status text not null check (status in ('in_progress', 'success', 'cancelled')),
  started_at timestamptz not null,
  ends_at timestamptz not null,
  cancel_reason text,
  completed_at timestamptz,
  released_count integer not null default 0
);

create index jailbreak_attempts_status_idx on public.jailbreak_attempts (game_id, status);

create table public.game_events (
  id bigint generated always as identity primary key,
  game_id uuid not null references public.games (id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  actor_member_id uuid,
  created_at timestamptz not null
);

create index game_events_game_idx on public.game_events (game_id, id desc);

create table public.join_requests (
  id uuid primary key default gen_random_uuid(),
  game_id uuid not null references public.games (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  nickname text not null,
  avatar text not null,
  status text not null check (status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null,
  unique (game_id, user_id)
);

create index join_requests_game_idx on public.join_requests (game_id, status);

create table public.push_tokens (
  user_id uuid not null references auth.users (id) on delete cascade,
  token text not null,
  platform text not null check (platform in ('ios', 'android')),
  updated_at timestamptz not null,
  primary key (user_id, token)
);

create table private.rate_limits (
  user_id uuid not null,
  action text not null,
  window_start timestamptz not null,
  count integer not null,
  primary key (user_id, action)
);

create index games_live_idx on public.games (phase) where phase in ('lobby', 'head_start', 'active', 'paused');

-- 0002_engine.sql
-- Internal game engine. Clients cannot call private functions.

create or replace function private.now()
returns timestamptz
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_super boolean;
begin
  select r.rolsuper into v_super
  from pg_roles r
  where r.rolname = session_user::text;
  if coalesce(v_super, false)
     and current_setting('hunt.allow_time_override', true) = 'on'
     and nullif(current_setting('hunt.now', true), '') is not null
  then
    return current_setting('hunt.now', true)::timestamptz;
  end if;
  return clock_timestamp();
end;
$fn$;

create or replace function private.require_user()
returns uuid
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Sign in is required';
  end if;
  return v_uid;
end;
$fn$;

create or replace function private.assert_rate(p_uid uuid, p_action text, p_limit integer, p_window_seconds integer)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_count integer;
  v_now timestamptz := clock_timestamp();
begin
  insert into private.rate_limits as rl (user_id, action, window_start, count)
  values (p_uid, p_action, v_now, 1)
  on conflict (user_id, action) do update
    set count = case
          when rl.window_start < v_now - make_interval(secs => p_window_seconds) then 1
          else rl.count + 1
        end,
        window_start = case
          when rl.window_start < v_now - make_interval(secs => p_window_seconds) then v_now
          else rl.window_start
        end
  returning count into v_count;
  if v_count > p_limit then
    raise exception 'Slow down and try again';
  end if;
end;
$fn$;

create or replace function private.haversine_m(lat1 double precision, lng1 double precision, lat2 double precision, lng2 double precision)
returns double precision
language sql
immutable
set search_path = pg_catalog, public
as $fn$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2)
    + cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lng2 - lng1) / 2), 2)
  ));
$fn$;

create or replace function private.offset_point(lat double precision, lng double precision, distance_m double precision, bearing_deg double precision)
returns table (lat double precision, lng double precision)
language sql
immutable
set search_path = pg_catalog, public
as $fn$
  with params as (
    select
      radians(lat) as lat1,
      radians(lng) as lng1,
      radians(bearing_deg) as brng,
      distance_m / 6371000.0 as ang
  ),
  dest as (
    select
      asin(sin(lat1) * cos(ang) + cos(lat1) * sin(ang) * cos(brng)) as lat2,
      lng1,
      brng,
      ang,
      lat1
    from params
  )
  select
    degrees(lat2) as lat,
    (degrees(lng1 + atan2(
      sin(brng) * sin(ang) * cos(lat1),
      cos(ang) - sin(lat1) * sin(lat2)
    )) - floor((degrees(lng1 + atan2(
      sin(brng) * sin(ang) * cos(lat1),
      cos(ang) - sin(lat1) * sin(lat2)
    )) + 180) / 360) * 360) as lng
  from dest;
$fn$;

create or replace function private.clean_nickname(p_name text)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $fn$
declare
  v_name text := trim(coalesce(p_name, ''));
begin
  if v_name !~ '^[A-Za-z0-9][A-Za-z0-9 ._-]{1,15}$' then
    raise exception 'Nicknames must be 2-16 letters, numbers, spaces, dots, or dashes';
  end if;
  return v_name;
end;
$fn$;

create or replace function private.assert_avatar(p_avatar text)
returns void
language plpgsql
immutable
set search_path = pg_catalog, public
as $fn$
begin
  if p_avatar not in ('wolf', 'fox', 'hawk', 'lynx', 'bear', 'owl', 'viper', 'stag', 'pike', 'crow', 'moth', 'bison') then
    raise exception 'Choose an avatar';
  end if;
end;
$fn$;

create or replace function private.validate_arena(
  p_mode text,
  p_center_lat double precision,
  p_center_lng double precision,
  p_radius_m integer,
  p_jail_lat double precision,
  p_jail_lng double precision,
  p_hunter_count integer,
  p_max_players integer,
  p_head_start_seconds integer,
  p_duration_seconds integer,
  p_ping_interval_seconds integer,
  p_ping_radius_m integer,
  p_jailbreak_enabled boolean,
  p_jailbreak_hold_seconds integer
)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $fn$
declare
  v_jailbreak boolean;
begin
  if p_mode not in ('classic', 'infection') then
    raise exception 'Choose classic or infection';
  end if;
  if p_center_lat is null or p_center_lat <> p_center_lat or p_center_lat < -85 or p_center_lat > 85
     or p_center_lng is null or p_center_lng <> p_center_lng or p_center_lng < -180 or p_center_lng > 180
     or p_jail_lat is null or p_jail_lat <> p_jail_lat or p_jail_lat < -85 or p_jail_lat > 85
     or p_jail_lng is null or p_jail_lng <> p_jail_lng or p_jail_lng < -180 or p_jail_lng > 180
  then
    raise exception 'Pick a location on the map';
  end if;
  if p_radius_m < 50 or p_radius_m > 1000 then
    raise exception 'The playing radius must be between 50 and 1000 meters';
  end if;
  if p_hunter_count < 1 or p_max_players < 2 or p_max_players > 50 or p_hunter_count >= p_max_players then
    raise exception 'Set hunters and the player cap so at least one runner can join';
  end if;
  if p_head_start_seconds < 0 or p_head_start_seconds > 600 then
    raise exception 'Head start must be between 0 and 10 minutes';
  end if;
  if p_duration_seconds < 300 or p_duration_seconds > 5400 then
    raise exception 'The hunt must last between 5 and 90 minutes';
  end if;
  if p_ping_interval_seconds < 30 or p_ping_interval_seconds > 180 then
    raise exception 'Location pings must be between 30 and 180 seconds';
  end if;
  if p_ping_radius_m < 15 or p_ping_radius_m > 100 then
    raise exception 'The uncertainty radius must be between 15 and 100 meters';
  end if;
  if p_jailbreak_hold_seconds < 3 or p_jailbreak_hold_seconds > 20 then
    raise exception 'Jailbreak hold must be between 3 and 20 seconds';
  end if;
  if private.haversine_m(p_center_lat, p_center_lng, p_jail_lat, p_jail_lng) > p_radius_m then
    raise exception 'The jail has to be inside the playing area';
  end if;
  v_jailbreak := p_mode = 'classic' and p_jailbreak_enabled;
  return v_jailbreak;
end;
$fn$;

create or replace function private.log_event(p_game_id uuid, p_type text, p_payload jsonb, p_actor uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  v_payload := v_payload
    - 'lat' - 'lng' - 'latitude' - 'longitude'
    - 'center_lat' - 'center_lng' - 'centerLat' - 'centerLng'
    - 'accuracy' - 'accuracy_m' - 'accuracyM';
  insert into public.game_events (game_id, event_type, payload, actor_member_id, created_at)
  values (p_game_id, p_type, v_payload, p_actor, private.now());
end;
$fn$;

create or replace function private.lock_game(p_code text)
returns public.games
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
begin
  if length(v_code) < 4 or length(v_code) > 12 then
    raise exception 'Enter the 6-character game code';
  end if;
  select * into g from public.games where code = v_code for update;
  if not found then
    raise exception 'No game found for that code';
  end if;
  return g;
end;
$fn$;

create or replace function private.must_member(p_game_id uuid)
returns public.game_members
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  m public.game_members%rowtype;
begin
  select * into m
  from public.game_members
  where game_id = p_game_id and user_id = auth.uid() and has_left = false;
  if not found then
    raise exception 'You are not in this game';
  end if;
  return m;
end;
$fn$;

create or replace function private.next_proximity(p_prev text, p_distance double precision, p_reliable boolean)
returns text
language plpgsql
immutable
set search_path = pg_catalog, public
as $fn$
declare
  v_raw text;
  v_prev_rank integer;
  v_raw_rank integer;
  v_exit double precision;
begin
  if not p_reliable or p_distance is null then
    return 'unknown';
  end if;
  v_raw := case
    when p_distance <= 25 then 'danger'
    when p_distance <= 50 then 'warning'
    when p_distance <= 80 then 'near'
    else 'safe'
  end;
  if p_prev is null or p_prev = 'unknown' then
    return v_raw;
  end if;
  v_prev_rank := case p_prev when 'safe' then 0 when 'near' then 1 when 'warning' then 2 when 'danger' then 3 else -1 end;
  v_raw_rank := case v_raw when 'safe' then 0 when 'near' then 1 when 'warning' then 2 when 'danger' then 3 else -1 end;
  if v_raw_rank >= v_prev_rank then
    return v_raw;
  end if;
  v_exit := case p_prev when 'danger' then 37 when 'warning' then 62 when 'near' then 92 else 0 end;
  if p_distance <= v_exit then
    return p_prev;
  end if;
  return v_raw;
end;
$fn$;

create or replace function private.make_code(p_len integer)
returns text
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_out text := '';
  i integer;
begin
  for i in 1..p_len loop
    v_out := v_out || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
  end loop;
  return v_out;
end;
$fn$;

create or replace function private.mark_connections(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_now timestamptz := private.now();
begin
  update public.game_members
  set status = 'disconnected'
  where game_id = p_game_id
    and has_left = false
    and status = 'active'
    and (last_seen_at is null or last_seen_at < v_now - interval '75 seconds');

  update public.game_members
  set status = 'active'
  where game_id = p_game_id
    and has_left = false
    and status = 'disconnected'
    and last_seen_at >= v_now - interval '75 seconds';
end;
$fn$;

create or replace function private.update_proximity(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_now timestamptz := private.now();
begin
  update public.game_members m
  set proximity = private.next_proximity(m.proximity, sub.nearest, sub.reliable)
  from (
    select
      r.id,
      (
        select min(private.haversine_m(rl.lat, rl.lng, hl.lat, hl.lng))
        from public.game_members h
        join public.player_locations hl on hl.member_id = h.id
        where h.game_id = r.game_id
          and h.role = 'hunter'
          and h.has_left = false
          and h.status = 'active'
          and hl.accuracy_m <= 35
          and hl.updated_at >= v_now - interval '20 seconds'
      ) as nearest,
      (
        rl.member_id is not null
        and rl.accuracy_m <= 35
        and rl.updated_at >= v_now - interval '20 seconds'
      ) as reliable
    from public.game_members r
    left join public.player_locations rl on rl.member_id = r.id
    where r.game_id = p_game_id
      and r.role = 'runner'
      and r.has_left = false
      and r.status in ('active', 'disconnected')
  ) sub
  where m.id = sub.id;

  update public.game_members
  set proximity = 'unknown'
  where game_id = p_game_id
    and (role <> 'runner' or status not in ('active', 'disconnected') or has_left)
    and proximity <> 'unknown';
end;
$fn$;

create or replace function private.expire_tags(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
begin
  update public.tag_requests
  set status = 'expired', resolved_at = private.now()
  where game_id = p_game_id
    and status in ('pending', 'disputed')
    and expires_at <= private.now();
end;
$fn$;

create or replace function private.check_winner(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  v_alive integer;
  v_now timestamptz := private.now();
  v_winner text;
begin
  select * into g from public.games where id = p_game_id for update;
  if g.phase <> 'active' then
    return;
  end if;
  select count(*) into v_alive
  from public.game_members
  where game_id = p_game_id
    and role = 'runner'
    and has_left = false
    and status in ('active', 'disconnected');

  if v_alive = 0 and exists (
    select 1 from public.game_members
    where game_id = p_game_id and role = 'hunter' and has_left = false
  ) then
    v_winner := 'hunters';
  elsif g.game_ends_at is not null and v_now >= g.game_ends_at and v_alive > 0 then
    v_winner := 'runners';
  elsif g.game_ends_at is not null and v_now >= g.game_ends_at then
    v_winner := 'hunters';
  end if;

  if v_winner is null then
    return;
  end if;

  update public.games
  set phase = 'finished',
      winner = v_winner,
      finished_at = v_now,
      phase_ends_at = v_now,
      played_seconds = greatest(0, floor(extract(epoch from (v_now - coalesce(g.started_at, v_now))) - (g.paused_total_ms / 1000.0))::integer),
      version = version + 1,
      updated_at = v_now
  where id = g.id;

  update public.jailbreak_attempts
  set status = 'cancelled', cancel_reason = 'finished', completed_at = v_now
  where game_id = g.id and status = 'in_progress';

  update public.tag_requests
  set status = 'expired', resolved_at = v_now
  where game_id = g.id and status in ('pending', 'disputed');

  perform private.log_event(g.id, 'finished', jsonb_build_object('winner', v_winner, 'survivors', v_alive), null);
end;
$fn$;

create or replace function private.tick_jailbreaks(p_game_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  a public.jailbreak_attempts%rowtype;
  m public.game_members%rowtype;
  loc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_dist double precision;
  v_released integer;
  v_name text;
  v_has_fix boolean;
begin
  select * into g from public.games where id = p_game_id;
  if g.phase <> 'active' or g.mode <> 'classic' or not g.jailbreak_enabled then
    update public.jailbreak_attempts
    set status = 'cancelled', cancel_reason = 'unavailable', completed_at = v_now
    where game_id = p_game_id and status = 'in_progress';
    return;
  end if;

  for a in
    select * from public.jailbreak_attempts
    where game_id = p_game_id and status = 'in_progress'
    order by id
    for update
  loop
    select * into m from public.game_members where id = a.member_id for update;
    select * into loc from public.player_locations where member_id = a.member_id;
    v_has_fix := found;
    v_dist := null;
    if v_has_fix then
      v_dist := private.haversine_m(loc.lat, loc.lng, g.jail_lat, g.jail_lng);
    end if;

    if m.id is null or m.has_left or m.role <> 'runner' or m.status <> 'active' then
      update public.jailbreak_attempts
      set status = 'cancelled', cancel_reason = 'ineligible', completed_at = v_now
      where id = a.id;
    elsif not v_has_fix or loc.accuracy_m > 20 or loc.updated_at < v_now - interval '12 seconds'
          or v_dist is null or v_dist > g.jail_radius_m or v_dist + loc.accuracy_m > g.jail_radius_m + 8
    then
      update public.jailbreak_attempts
      set status = 'cancelled', cancel_reason = 'location', completed_at = v_now
      where id = a.id;
    elsif v_now >= a.ends_at then
      update public.game_members
      set status = 'active'
      where game_id = p_game_id and status = 'jailed' and has_left = false and role = 'runner';
      get diagnostics v_released = row_count;
      if v_released = 0 then
        update public.jailbreak_attempts
        set status = 'cancelled', cancel_reason = 'no_prisoners', completed_at = v_now
        where id = a.id;
      else
        update public.jailbreak_attempts
        set status = 'success', completed_at = v_now, released_count = v_released
        where id = a.id;
        select nickname into v_name from public.game_members where id = a.member_id;
        perform private.log_event(
          p_game_id,
          'jailbreak',
          jsonb_build_object('by', v_name, 'released', v_released),
          a.member_id
        );
      end if;
    end if;
  end loop;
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
    perform private.generate_pings(g.id);
    perform private.check_winner(g.id);
  end if;

  perform set_config('hunt.in_advance', '0', true);
end;
$fn$;

create or replace function private.apply_tag(p_tag_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  t public.tag_requests%rowtype;
  g public.games%rowtype;
  hunter public.game_members%rowtype;
  runner public.game_members%rowtype;
  v_now timestamptz := private.now();
begin
  select * into t from public.tag_requests where id = p_tag_id for update;
  if not found then
    raise exception 'Tag not found';
  end if;
  if t.status not in ('pending', 'disputed') then
    raise exception 'This tag was already resolved';
  end if;
  if t.expires_at <= v_now then
    update public.tag_requests set status = 'expired', resolved_at = v_now where id = t.id;
    raise exception 'This tag expired';
  end if;

  select * into g from public.games where id = t.game_id for update;
  if g.phase <> 'active' then
    raise exception 'Tags are frozen right now';
  end if;
  select * into hunter from public.game_members where id = t.hunter_member_id for update;
  select * into runner from public.game_members where id = t.runner_member_id for update;
  if hunter.role <> 'hunter' or hunter.status <> 'active' or hunter.has_left then
    raise exception 'The hunter can no longer tag';
  end if;
  if runner.role <> 'runner' or runner.status <> 'active' or runner.has_left then
    raise exception 'That runner is no longer free';
  end if;

  if g.mode = 'infection' then
    update public.game_members set role = 'hunter', status = 'active' where id = runner.id;
  else
    update public.game_members set status = 'jailed' where id = runner.id;
  end if;

  update public.jailbreak_attempts
  set status = 'cancelled', cancel_reason = 'tagged', completed_at = v_now
  where member_id = runner.id and status = 'in_progress';

  update public.tag_requests
  set status = 'accepted', resolved_at = v_now, resolved_by = auth.uid()
  where id = t.id;

  perform private.log_event(
    g.id,
    'tag_confirmed',
    jsonb_build_object('hunter', hunter.nickname, 'runner', runner.nickname, 'mode', g.mode),
    hunter.id
  );
  perform private.check_winner(g.id);
end;
$fn$;

create or replace function private.cleanup()
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  v_now timestamptz := private.now();
begin
  delete from public.player_locations where updated_at < v_now - interval '24 hours';
  delete from public.ping_reveals where created_at < v_now - interval '24 hours';
  delete from private.rate_limits where window_start < clock_timestamp() - interval '1 day';
  update public.games
  set phase = 'cancelled', finished_at = v_now, updated_at = v_now, version = version + 1
  where phase = 'lobby' and expires_at < v_now;
  update public.games
  set phase = 'cancelled', finished_at = v_now, updated_at = v_now, version = version + 1
  where phase = 'paused' and paused_at < v_now - interval '2 hours';
  update public.games
  set phase = 'cancelled', finished_at = v_now, updated_at = v_now, version = version + 1
  where phase in ('head_start', 'active') and expires_at < v_now;
end;
$fn$;

-- 0003_api.sql
-- Role-filtered game state and the mutations clients are allowed to call.

create or replace function private.build_state(p_game_id uuid, p_user_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
  me public.game_members%rowtype;
  loc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_remaining integer := 0;
  v_ping_remaining integer := 0;
  v_phase_ends timestamptz;
  v_next_ping timestamptz;
  v_paused_name text;
  v_outside boolean := false;
  v_outside_for integer := 0;
  v_grace integer := 0;
  v_my_lat double precision;
  v_my_lng double precision;
  v_my_acc double precision;
  v_my_age integer;
  v_cooldown integer := 0;
  v_reason text := 'unavailable';
  v_jb_start timestamptz;
  v_jb_end timestamptz;
  v_jailed boolean;
  v_dist double precision;
  v_has_fix boolean := false;
  v_members jsonb := '[]'::jsonb;
  v_reveals jsonb := '[]'::jsonb;
  v_teammates jsonb := '[]'::jsonb;
  v_targets jsonb := '[]'::jsonb;
  v_tags jsonb := '[]'::jsonb;
  v_refs jsonb := '[]'::jsonb;
  v_requests jsonb := '[]'::jsonb;
  v_events jsonb := '[]'::jsonb;
  v_confirmed integer := 0;
  v_personal_tags integer := 0;
  v_breaks integer := 0;
  v_personal_breaks integer := 0;
  v_alive integer := 0;
  v_jailed_count integer := 0;
  v_hunters integer := 0;
  v_duration integer := 0;
  rec record;
  hloc public.player_locations%rowtype;
  v_limit double precision;
  v_contact double precision;
  v_count integer := 0;
begin
  select * into g from public.games where id = p_game_id;
  if not found then
    raise exception 'No game found for that code';
  end if;
  select * into me
  from public.game_members
  where game_id = p_game_id and user_id = p_user_id and has_left = false;
  if not found then
    raise exception 'You are not in this game';
  end if;

  v_remaining := case
    when g.phase = 'paused' then coalesce(g.timer_remaining_ms, 0)::integer
    when g.phase = 'head_start' and g.head_start_ends_at is not null
      then greatest(0, floor(extract(epoch from (g.head_start_ends_at - v_now)) * 1000)::integer)
    when g.phase = 'active' and g.game_ends_at is not null
      then greatest(0, floor(extract(epoch from (g.game_ends_at - v_now)) * 1000)::integer)
    else 0
  end;
  v_ping_remaining := case
    when g.phase = 'paused' then coalesce(g.ping_remaining_ms, 0)::integer
    when g.phase = 'active' and g.next_ping_at is not null
      then greatest(0, floor(extract(epoch from (g.next_ping_at - v_now)) * 1000)::integer)
    else 0
  end;
  v_phase_ends := case
    when g.phase = 'head_start' then g.head_start_ends_at
    when g.phase = 'active' then g.game_ends_at
    else null
  end;
  v_next_ping := case when g.phase = 'active' then g.next_ping_at else null end;

  select nickname into v_paused_name
  from public.game_members
  where game_id = g.id and user_id = g.paused_by
  limit 1;

  if me.outside_since is null then
    v_grace := g.boundary_grace_seconds;
  else
    v_outside := true;
    v_outside_for := greatest(0, floor(extract(epoch from (v_now - me.outside_since)))::integer);
    v_grace := greatest(0, g.boundary_grace_seconds - v_outside_for);
  end if;

  select * into loc from public.player_locations where member_id = me.id;
  if found then
    v_my_lat := loc.lat;
    v_my_lng := loc.lng;
    v_my_acc := loc.accuracy_m;
    v_my_age := greatest(0, floor(extract(epoch from (v_now - loc.updated_at)))::integer);
  end if;

  select coalesce(greatest(0, ceil(extract(epoch from (
    max(created_at) + make_interval(secs => g.tag_cooldown_seconds) - v_now
  )))::integer), 0)
  into v_cooldown
  from public.tag_requests
  where hunter_member_id = me.id
    and status <> 'cancelled'
    and created_at > v_now - make_interval(secs => g.tag_cooldown_seconds);

  select started_at, ends_at into v_jb_start, v_jb_end
  from public.jailbreak_attempts
  where member_id = me.id and game_id = g.id and status = 'in_progress'
  order by started_at desc
  limit 1;

  select exists (
    select 1 from public.game_members
    where game_id = g.id and status = 'jailed' and has_left = false
  ) into v_jailed;

  if g.mode <> 'classic' or not g.jailbreak_enabled then
    v_reason := 'disabled';
  elsif me.role <> 'runner' or me.status <> 'active' then
    v_reason := 'unavailable';
  elsif not v_jailed then
    v_reason := 'no_prisoners';
  elsif v_jb_start is not null then
    v_reason := 'holding';
  elsif v_my_lat is null or v_my_acc > 20 or v_my_age is null or v_my_age > 12 then
    v_reason := 'outside';
  else
    v_dist := private.haversine_m(v_my_lat, v_my_lng, g.jail_lat, g.jail_lng);
    if v_dist > g.jail_radius_m or v_dist + v_my_acc > g.jail_radius_m + 8 then
      v_reason := 'outside';
    else
      v_reason := 'ready';
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'memberId', m.id,
    'nickname', m.nickname,
    'avatar', m.avatar,
    'role', m.role,
    'isHost', m.is_host,
    'status', m.status,
    'locationReady', m.location_ready,
    'backgroundReady', m.background_ready,
    'connected', coalesce(m.last_seen_at > v_now - interval '20 seconds', false),
    'lastSeenAt', m.last_seen_at
  ) order by m.joined_at), '[]'::jsonb)
  into v_members
  from public.game_members m
  where m.game_id = g.id and m.has_left = false;

  if me.role = 'hunter' and g.ping_cycle > 0 then
    select coalesce(jsonb_agg(jsonb_build_object(
      'memberId', r.id,
      'nickname', r.nickname,
      'centerLat', pr.center_lat,
      'centerLng', pr.center_lng,
      'radiusM', pr.radius_m,
      'accuracyM', pr.accuracy_m,
      'sampledAt', pr.sampled_at,
      'ageSeconds', greatest(0, floor(extract(epoch from (v_now - pr.sampled_at)))::integer),
      'stale', r.status <> 'active' or pr.sampled_at < v_now - interval '2 minutes'
    ) order by r.nickname), '[]'::jsonb)
    into v_reveals
    from public.ping_reveals pr
    join public.game_members r on r.id = pr.member_id
    where pr.game_id = g.id and pr.ping_cycle = g.ping_cycle;
  end if;

  if me.role in ('hunter', 'runner') then
    select coalesce(jsonb_agg(jsonb_build_object(
      'memberId', r.id,
      'nickname', r.nickname,
      'role', r.role,
      'status', r.status,
      'lat', rl.lat,
      'lng', rl.lng,
      'accuracyM', rl.accuracy_m,
      'ageSeconds', greatest(0, floor(extract(epoch from (v_now - rl.updated_at)))::integer)
    ) order by r.nickname), '[]'::jsonb)
    into v_teammates
    from public.game_members r
    join public.player_locations rl on rl.member_id = r.id
    where r.game_id = g.id
      and r.id <> me.id
      and r.has_left = false
      and r.role = me.role
      and rl.accuracy_m <= 40
      and rl.updated_at >= v_now - interval '30 seconds'
      and (
        (me.role = 'hunter' and r.status = 'active')
        or (me.role = 'runner' and r.status in ('active', 'jailed'))
      );
  end if;

  if me.role = 'referee' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'memberId', r.id,
      'nickname', r.nickname,
      'role', r.role,
      'status', r.status,
      'lat', rl.lat,
      'lng', rl.lng,
      'accuracyM', rl.accuracy_m,
      'ageSeconds', greatest(0, floor(extract(epoch from (v_now - rl.updated_at)))::integer)
    ) order by r.nickname), '[]'::jsonb)
    into v_refs
    from public.game_members r
    join public.player_locations rl on rl.member_id = r.id
    where r.game_id = g.id
      and r.has_left = false
      and rl.updated_at >= v_now - interval '2 minutes';
  end if;

  if me.role = 'hunter' and g.phase = 'active' then
    select * into hloc from public.player_locations where member_id = me.id;
    v_has_fix := found
      and hloc.accuracy_m <= 45
      and hloc.updated_at >= v_now - interval '20 seconds';
    if v_has_fix then
      for rec in
        select r.id, r.nickname, r.avatar, rl.lat, rl.lng, rl.accuracy_m
        from public.game_members r
        join public.player_locations rl on rl.member_id = r.id
        where r.game_id = g.id
          and r.role = 'runner'
          and r.status = 'active'
          and r.has_left = false
          and rl.accuracy_m <= 45
          and rl.updated_at >= v_now - interval '20 seconds'
        order by r.nickname
      loop
        exit when v_count >= 8;
        v_dist := private.haversine_m(hloc.lat, hloc.lng, rec.lat, rec.lng);
        v_limit := least(80.0, g.tag_distance_m + hloc.accuracy_m + rec.accuracy_m);
        if v_dist <= v_limit then
          v_contact := least(40.0, 25.0 + hloc.accuracy_m + rec.accuracy_m);
          v_targets := v_targets || jsonb_build_array(jsonb_build_object(
            'memberId', rec.id,
            'nickname', rec.nickname,
            'avatar', rec.avatar,
            'band', case when v_dist <= v_contact then 'contact' else 'near' end
          ));
          v_count := v_count + 1;
        end if;
      end loop;
    end if;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'hunterMemberId', t.hunter_member_id,
    'runnerMemberId', t.runner_member_id,
    'hunterNickname', hn.nickname,
    'runnerNickname', rn.nickname,
    'status', t.status,
    'createdAt', t.created_at,
    'expiresAt', t.expires_at
  ) order by t.created_at), '[]'::jsonb)
  into v_tags
  from public.tag_requests t
  join public.game_members hn on hn.id = t.hunter_member_id
  join public.game_members rn on rn.id = t.runner_member_id
  where t.game_id = g.id
    and t.status in ('pending', 'disputed')
    and (
      t.hunter_member_id = me.id
      or t.runner_member_id = me.id
      or me.is_host
      or me.role = 'referee'
    );

  if me.is_host or me.role = 'referee' then
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', jr.id,
      'nickname', jr.nickname,
      'avatar', jr.avatar,
      'createdAt', jr.created_at
    ) order by jr.created_at), '[]'::jsonb)
    into v_requests
    from public.join_requests jr
    where jr.game_id = g.id and jr.status = 'pending';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', e.id,
    'type', e.event_type,
    'payload', e.payload,
    'actorMemberId', e.actor_member_id,
    'createdAt', e.created_at
  ) order by e.id desc), '[]'::jsonb)
  into v_events
  from (
    select * from public.game_events
    where game_id = g.id
    order by id desc
    limit 20
  ) e;

  select
    count(*) filter (where status = 'accepted')::integer,
    count(*) filter (where status = 'accepted' and hunter_member_id = me.id)::integer
  into v_confirmed, v_personal_tags
  from public.tag_requests
  where game_id = g.id;

  select
    count(*) filter (where status = 'success')::integer,
    count(*) filter (where status = 'success' and member_id = me.id)::integer
  into v_breaks, v_personal_breaks
  from public.jailbreak_attempts
  where game_id = g.id;

  select
    count(*) filter (where role = 'runner' and has_left = false and status in ('active', 'disconnected'))::integer,
    count(*) filter (where role = 'runner' and has_left = false and status = 'jailed')::integer,
    count(*) filter (where role = 'hunter' and has_left = false)::integer
  into v_alive, v_jailed_count, v_hunters
  from public.game_members
  where game_id = g.id;

  if g.started_at is not null then
    v_duration := greatest(0, floor(
      extract(epoch from (coalesce(g.finished_at, v_now) - g.started_at))
      - (g.paused_total_ms / 1000.0)
      - case
          when g.phase = 'paused' and g.paused_at is not null then extract(epoch from (v_now - g.paused_at))
          else 0
        end
    )::integer);
  end if;

  return jsonb_build_object(
    'serverNow', v_now,
    'game', jsonb_build_object(
      'id', g.id,
      'code', g.code,
      'mode', g.mode,
      'phase', g.phase,
      'centerLat', g.center_lat,
      'centerLng', g.center_lng,
      'radiusM', g.radius_m,
      'jailLat', g.jail_lat,
      'jailLng', g.jail_lng,
      'jailRadiusM', g.jail_radius_m,
      'hunterCount', g.hunter_count,
      'maxPlayers', g.max_players,
      'headStartSeconds', g.head_start_seconds,
      'durationSeconds', g.duration_seconds,
      'pingIntervalSeconds', g.ping_interval_seconds,
      'pingRadiusM', g.ping_radius_m,
      'jailbreakEnabled', g.jailbreak_enabled,
      'jailbreakHoldSeconds', g.jailbreak_hold_seconds,
      'boundaryGraceSeconds', g.boundary_grace_seconds,
      'phaseEndsAt', v_phase_ends,
      'nextPingAt', v_next_ping,
      'remainingMs', v_remaining,
      'pingRemainingMs', v_ping_remaining,
      'timerFrozen', g.phase = 'paused',
      'pingCycle', g.ping_cycle,
      'winner', g.winner,
      'pausedByNickname', v_paused_name,
      'pauseReason', g.pause_reason,
      'startedAt', g.started_at,
      'finishedAt', g.finished_at,
      'rematchCode', g.rematch_code,
      'version', g.version
    ),
    'me', jsonb_build_object(
      'memberId', me.id,
      'nickname', me.nickname,
      'avatar', me.avatar,
      'role', me.role,
      'isHost', me.is_host,
      'status', me.status,
      'locationReady', me.location_ready,
      'backgroundReady', me.background_ready,
      'proximity', me.proximity,
      'outsideBoundary', v_outside,
      'outsideForSeconds', v_outside_for,
      'graceRemainingSeconds', v_grace,
      'locationAgeSeconds', v_my_age,
      'accuracyM', v_my_acc,
      'myLat', v_my_lat,
      'myLng', v_my_lng,
      'tagCooldownSeconds', v_cooldown,
      'jailbreak', jsonb_build_object(
        'reason', v_reason,
        'startedAt', v_jb_start,
        'endsAt', v_jb_end
      )
    ),
    'members', v_members,
    'reveals', v_reveals,
    'teammates', v_teammates,
    'tagTargets', v_targets,
    'pendingTags', v_tags,
    'refereeLocations', v_refs,
    'joinRequests', v_requests,
    'events', v_events,
    'stats', jsonb_build_object(
      'confirmedTags', v_confirmed,
      'successfulJailbreaks', v_breaks,
      'survivingRunners', v_alive,
      'jailedRunners', v_jailed_count,
      'hunters', v_hunters,
      'durationSeconds', v_duration,
      'personalTags', v_personal_tags,
      'personalJailbreaks', v_personal_breaks
    )
  );
end;
$fn$;

create or replace function public.create_game(
  p_nickname text,
  p_avatar text,
  p_mode text,
  p_role text,
  p_center_lat double precision,
  p_center_lng double precision,
  p_radius_m integer,
  p_jail_lat double precision,
  p_jail_lng double precision,
  p_hunter_count integer,
  p_max_players integer,
  p_head_start_seconds integer,
  p_duration_seconds integer,
  p_ping_interval_seconds integer,
  p_ping_radius_m integer,
  p_jailbreak_enabled boolean,
  p_jailbreak_hold_seconds integer,
  p_agree boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  v_name text;
  v_jailbreak boolean;
  v_code text;
  v_id uuid;
  v_now timestamptz := private.now();
  i integer;
begin
  perform private.assert_rate(v_uid, 'create_game', 20, 3600);
  if p_agree is not true then
    raise exception 'Agree to the safety rules to play';
  end if;
  if p_role not in ('hunter', 'runner', 'referee') then
    raise exception 'Choose a role';
  end if;
  v_name := private.clean_nickname(p_nickname);
  perform private.assert_avatar(p_avatar);
  v_jailbreak := private.validate_arena(
    p_mode, p_center_lat, p_center_lng, p_radius_m, p_jail_lat, p_jail_lng,
    p_hunter_count, p_max_players, p_head_start_seconds, p_duration_seconds,
    p_ping_interval_seconds, p_ping_radius_m, p_jailbreak_enabled, p_jailbreak_hold_seconds
  );

  for i in 1..12 loop
    v_code := private.make_code(6);
    begin
      insert into public.games (
        code, host_id, mode, center_lat, center_lng, radius_m, jail_lat, jail_lng,
        hunter_count, max_players, head_start_seconds, duration_seconds,
        ping_interval_seconds, ping_radius_m, jailbreak_enabled, jailbreak_hold_seconds,
        created_at, updated_at, expires_at
      ) values (
        v_code, v_uid, p_mode, p_center_lat, p_center_lng, p_radius_m, p_jail_lat, p_jail_lng,
        p_hunter_count, p_max_players, p_head_start_seconds, p_duration_seconds,
        p_ping_interval_seconds, p_ping_radius_m, v_jailbreak, p_jailbreak_hold_seconds,
        v_now, v_now, v_now + interval '12 hours'
      )
      returning id into v_id;
      exit;
    exception
      when unique_violation then
        v_id := null;
    end;
  end loop;
  if v_id is null then
    raise exception 'Could not create a game code. Try again.';
  end if;

  insert into public.game_members (
    game_id, user_id, nickname, avatar, role, is_host, status, last_seen_at, joined_at
  ) values (
    v_id, v_uid, v_name, p_avatar, p_role, true, 'active', v_now, v_now
  );
  perform private.log_event(v_id, 'game_created', jsonb_build_object('mode', p_mode), null);
  return private.build_state(v_id, v_uid);
end;
$fn$;

create or replace function public.join_game(p_code text, p_nickname text, p_avatar text, p_agree boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  m public.game_members%rowtype;
  v_name text;
  v_now timestamptz := private.now();
  v_count integer;
  v_member_id uuid;
begin
  perform private.assert_rate(v_uid, 'join_game', 30, 600);
  if p_agree is not true then
    raise exception 'Agree to the safety rules to play';
  end if;
  v_name := private.clean_nickname(p_nickname);
  perform private.assert_avatar(p_avatar);
  g := private.lock_game(p_code);

  select * into m from public.game_members where game_id = g.id and user_id = v_uid;
  if found and not m.has_left then
    update public.game_members set last_seen_at = v_now where id = m.id;
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase in ('finished', 'cancelled') then
    if g.rematch_code is not null then
      raise exception 'This game is over. Join the rematch with code %', g.rematch_code;
    end if;
    raise exception 'This game is over';
  end if;

  if found and m.has_left and g.phase = 'lobby' then
    update public.game_members
    set has_left = false, nickname = v_name, avatar = p_avatar, role = 'runner',
        status = 'active', is_host = false, last_seen_at = v_now, proximity = 'unknown',
        location_ready = false, outside_since = null
    where id = m.id;
    perform private.log_event(g.id, 'player_joined', jsonb_build_object('nickname', v_name), m.id);
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase <> 'lobby' then
    insert into public.join_requests (game_id, user_id, nickname, avatar, status, created_at)
    values (g.id, v_uid, v_name, p_avatar, 'pending', v_now)
    on conflict (game_id, user_id) do update
      set nickname = excluded.nickname, avatar = excluded.avatar, status = 'pending', created_at = excluded.created_at;
    perform private.log_event(g.id, 'join_requested', jsonb_build_object('nickname', v_name), null);
    return jsonb_build_object(
      'pending', true,
      'code', g.code,
      'message', 'The host has to approve you because the game has already started.'
    );
  end if;

  select count(*) into v_count from public.game_members where game_id = g.id and has_left = false;
  if v_count >= g.max_players then
    raise exception 'This game is full';
  end if;

  begin
    insert into public.game_members (
      game_id, user_id, nickname, avatar, role, is_host, status, last_seen_at, joined_at
    ) values (
      g.id, v_uid, v_name, p_avatar, 'runner', false, 'active', v_now, v_now
    )
    returning id into v_member_id;
  exception
    when unique_violation then
      if exists (
        select 1 from public.game_members
        where game_id = g.id and user_id = v_uid and has_left = false
      ) then
        return private.build_state(g.id, v_uid);
      end if;
      raise exception 'That nickname is already in this game';
  end;

  perform private.log_event(g.id, 'player_joined', jsonb_build_object('nickname', v_name), v_member_id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.cancel_join_request(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
begin
  g := private.lock_game(p_code);
  delete from public.join_requests
  where game_id = g.id and user_id = v_uid and status = 'pending';
  return jsonb_build_object('ok', true);
end;
$fn$;

create or replace function public.approve_join(p_code text, p_request_id uuid)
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
  req public.join_requests%rowtype;
  existing public.game_members%rowtype;
  v_now timestamptz := private.now();
  v_count integer;
begin
  perform private.assert_rate(v_uid, 'approve_join', 40, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not (me.is_host or me.role = 'referee') then
    raise exception 'Only the host or a referee can do that';
  end if;
  select * into req from public.join_requests where id = p_request_id and game_id = g.id for update;
  if not found or req.status <> 'pending' then
    raise exception 'That request is no longer waiting';
  end if;
  perform private.clean_nickname(req.nickname);
  perform private.assert_avatar(req.avatar);

  select * into existing from public.game_members where game_id = g.id and user_id = req.user_id;
  if found then
    update public.game_members
    set has_left = false, nickname = req.nickname, avatar = req.avatar, last_seen_at = v_now
    where id = existing.id;
    if g.phase = 'lobby' then
      update public.game_members
      set role = 'runner', status = 'active', is_host = false
      where id = existing.id;
    end if;
  else
    select count(*) into v_count from public.game_members where game_id = g.id and has_left = false;
    if v_count >= g.max_players then
      raise exception 'This game is full';
    end if;
    insert into public.game_members (
      game_id, user_id, nickname, avatar, role, is_host, status, last_seen_at, joined_at
    ) values (
      g.id, req.user_id, req.nickname, req.avatar, 'runner', false, 'active', v_now, v_now
    );
  end if;

  update public.join_requests set status = 'approved' where id = req.id;
  perform private.log_event(g.id, 'player_joined', jsonb_build_object('nickname', req.nickname), null);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.reject_join(p_code text, p_request_id uuid)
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
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not (me.is_host or me.role = 'referee') then
    raise exception 'Only the host or a referee can do that';
  end if;
  update public.join_requests
  set status = 'rejected'
  where id = p_request_id and game_id = g.id and status = 'pending';
  if not found then
    raise exception 'That request is no longer waiting';
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.update_settings(
  p_code text,
  p_mode text,
  p_center_lat double precision,
  p_center_lng double precision,
  p_radius_m integer,
  p_jail_lat double precision,
  p_jail_lng double precision,
  p_hunter_count integer,
  p_max_players integer,
  p_head_start_seconds integer,
  p_duration_seconds integer,
  p_ping_interval_seconds integer,
  p_ping_radius_m integer,
  p_jailbreak_enabled boolean,
  p_jailbreak_hold_seconds integer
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
  v_jailbreak boolean;
  v_count integer;
  v_now timestamptz := private.now();
begin
  perform private.assert_rate(v_uid, 'settings', 40, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can change settings';
  end if;
  if g.phase <> 'lobby' then
    raise exception 'Settings lock when the game starts';
  end if;
  v_jailbreak := private.validate_arena(
    p_mode, p_center_lat, p_center_lng, p_radius_m, p_jail_lat, p_jail_lng,
    p_hunter_count, p_max_players, p_head_start_seconds, p_duration_seconds,
    p_ping_interval_seconds, p_ping_radius_m, p_jailbreak_enabled, p_jailbreak_hold_seconds
  );
  select count(*) into v_count from public.game_members where game_id = g.id and has_left = false;
  if p_max_players < v_count then
    raise exception 'The player cap is lower than the number of people already here';
  end if;
  update public.games
  set mode = p_mode,
      center_lat = p_center_lat,
      center_lng = p_center_lng,
      radius_m = p_radius_m,
      jail_lat = p_jail_lat,
      jail_lng = p_jail_lng,
      hunter_count = p_hunter_count,
      max_players = p_max_players,
      head_start_seconds = p_head_start_seconds,
      duration_seconds = p_duration_seconds,
      ping_interval_seconds = p_ping_interval_seconds,
      ping_radius_m = p_ping_radius_m,
      jailbreak_enabled = v_jailbreak,
      jailbreak_hold_seconds = p_jailbreak_hold_seconds,
      updated_at = v_now,
      version = version + 1
  where id = g.id;
  perform private.log_event(g.id, 'settings_updated', jsonb_build_object('mode', p_mode), me.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.set_member_role(p_code text, p_member_id uuid, p_role text)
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
  target public.game_members%rowtype;
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can assign roles';
  end if;
  if g.phase <> 'lobby' then
    raise exception 'Roles lock when the game starts';
  end if;
  if p_role not in ('hunter', 'runner', 'referee') then
    raise exception 'Choose a role';
  end if;
  select * into target from public.game_members where id = p_member_id and game_id = g.id and has_left = false for update;
  if not found then
    raise exception 'That player is not in the lobby';
  end if;
  update public.game_members set role = p_role where id = target.id;
  perform private.log_event(g.id, 'role_changed', jsonb_build_object('nickname', target.nickname, 'role', p_role), me.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.randomize_hunters(p_code text)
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
  v_pool integer;
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can assign roles';
  end if;
  if g.phase <> 'lobby' then
    raise exception 'Roles lock when the game starts';
  end if;
  select count(*) into v_pool
  from public.game_members
  where game_id = g.id and has_left = false and role <> 'referee';
  if v_pool < g.hunter_count + 1 then
    raise exception 'Need at least % people who are not referees', g.hunter_count + 1;
  end if;
  update public.game_members
  set role = 'runner'
  where game_id = g.id and has_left = false and role <> 'referee';
  update public.game_members
  set role = 'hunter'
  where id in (
    select id from public.game_members
    where game_id = g.id and has_left = false and role = 'runner'
    order by random()
    limit g.hunter_count
  );
  perform private.log_event(g.id, 'hunters_randomized', jsonb_build_object('hunters', g.hunter_count), me.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.remove_member(p_code text, p_member_id uuid)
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
  target public.game_members%rowtype;
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can remove players';
  end if;
  select * into target from public.game_members where id = p_member_id and game_id = g.id and has_left = false for update;
  if not found then
    raise exception 'That player is not in the game';
  end if;
  if target.id = me.id then
    raise exception 'Use leave game to remove yourself';
  end if;
  update public.game_members set has_left = true where id = target.id;
  perform private.log_event(g.id, 'player_removed', jsonb_build_object('nickname', target.nickname), me.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.transfer_host(p_code text, p_member_id uuid)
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
  target public.game_members%rowtype;
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can transfer the host';
  end if;
  select * into target from public.game_members where id = p_member_id and game_id = g.id and has_left = false for update;
  if not found then
    raise exception 'That player is not in the game';
  end if;
  update public.game_members set is_host = false where game_id = g.id;
  update public.game_members set is_host = true where id = target.id;
  update public.games set host_id = target.user_id, version = version + 1, updated_at = private.now() where id = g.id;
  perform private.log_event(g.id, 'host_transferred', jsonb_build_object('nickname', target.nickname), target.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.start_game(p_code text)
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
  v_hunters integer;
  v_runners integer;
  v_now timestamptz := private.now();
begin
  perform private.assert_rate(v_uid, 'start_game', 20, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can start the game';
  end if;
  if g.phase <> 'lobby' then
    return private.build_state(g.id, v_uid);
  end if;
  select
    count(*) filter (where role = 'hunter')::integer,
    count(*) filter (where role = 'runner')::integer
  into v_hunters, v_runners
  from public.game_members
  where game_id = g.id and has_left = false;
  if v_hunters = 0 then
    raise exception 'Assign hunters, or tap randomize, before starting';
  end if;
  if v_runners = 0 then
    raise exception 'Add at least one runner before starting';
  end if;
  if v_hunters <> g.hunter_count then
    raise exception 'This game is set for % hunters but % are assigned', g.hunter_count, v_hunters;
  end if;

  update public.game_members
  set status = 'active', proximity = 'unknown', outside_since = null
  where game_id = g.id and has_left = false;

  if g.head_start_seconds > 0 then
    update public.games
    set phase = 'head_start',
        started_at = v_now,
        head_start_ends_at = v_now + make_interval(secs => g.head_start_seconds),
        phase_ends_at = v_now + make_interval(secs => g.head_start_seconds),
        next_ping_at = null,
        expires_at = v_now + interval '12 hours',
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  else
    update public.games
    set phase = 'active',
        started_at = v_now,
        game_ends_at = v_now + make_interval(secs => g.duration_seconds),
        phase_ends_at = v_now + make_interval(secs => g.duration_seconds),
        next_ping_at = v_now,
        expires_at = v_now + interval '12 hours',
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  end if;

  perform private.log_event(g.id, 'game_started', jsonb_build_object('mode', g.mode), me.id);
  perform private.advance(g.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.pause_game(p_code text, p_reason text)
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
  v_remaining bigint;
  v_ping bigint;
  v_reason text := left(trim(coalesce(p_reason, 'safety')), 80);
begin
  perform private.assert_rate(v_uid, 'pause_game', 30, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  if g.phase = 'paused' then
    return private.build_state(g.id, v_uid);
  end if;
  if g.phase not in ('head_start', 'active') then
    raise exception 'The game is not running';
  end if;
  if v_reason = '' then
    v_reason := 'safety';
  end if;
  if g.phase = 'head_start' then
    v_remaining := greatest(0, floor(extract(epoch from (g.head_start_ends_at - v_now)) * 1000)::bigint);
    v_ping := null;
  else
    v_remaining := greatest(0, floor(extract(epoch from (g.game_ends_at - v_now)) * 1000)::bigint);
    v_ping := greatest(0, floor(extract(epoch from (g.next_ping_at - v_now)) * 1000)::bigint);
  end if;
  update public.games
  set paused_from_phase = g.phase,
      phase = 'paused',
      paused_at = v_now,
      paused_by = v_uid,
      pause_reason = v_reason,
      timer_remaining_ms = v_remaining,
      ping_remaining_ms = v_ping,
      phase_ends_at = null,
      updated_at = v_now,
      version = version + 1
  where id = g.id;
  update public.jailbreak_attempts
  set status = 'cancelled', cancel_reason = 'paused', completed_at = v_now
  where game_id = g.id and status = 'in_progress';
  perform private.log_event(g.id, 'paused', jsonb_build_object('by', me.nickname, 'reason', v_reason), me.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.resume_game(p_code text)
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
  v_pause_ms bigint;
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not (me.is_host or me.role = 'referee') then
    raise exception 'Only the host or a referee can resume';
  end if;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id for update;
  if g.phase <> 'paused' then
    raise exception 'The game is not paused';
  end if;
  v_pause_ms := greatest(0, floor(extract(epoch from (v_now - g.paused_at)) * 1000)::bigint);
  if g.paused_from_phase = 'head_start' then
    update public.games
    set phase = 'head_start',
        head_start_ends_at = v_now + (coalesce(g.timer_remaining_ms, 0) * interval '1 millisecond'),
        phase_ends_at = v_now + (coalesce(g.timer_remaining_ms, 0) * interval '1 millisecond'),
        paused_at = null,
        paused_from_phase = null,
        paused_total_ms = paused_total_ms + v_pause_ms,
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  else
    update public.games
    set phase = 'active',
        game_ends_at = v_now + (coalesce(g.timer_remaining_ms, 0) * interval '1 millisecond'),
        phase_ends_at = v_now + (coalesce(g.timer_remaining_ms, 0) * interval '1 millisecond'),
        next_ping_at = v_now + (coalesce(g.ping_remaining_ms, g.ping_interval_seconds * 1000) * interval '1 millisecond'),
        paused_at = null,
        paused_from_phase = null,
        paused_total_ms = paused_total_ms + v_pause_ms,
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  end if;
  update public.tag_requests
  set expires_at = expires_at + (v_pause_ms * interval '1 millisecond')
  where game_id = g.id and status in ('pending', 'disputed');
  perform private.log_event(g.id, 'resumed', jsonb_build_object('by', me.nickname), me.id);
  perform private.advance(g.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.leave_game(p_code text)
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
  v_next uuid;
  v_next_user uuid;
  v_now timestamptz := private.now();
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set has_left = true where id = me.id;
  perform private.log_event(g.id, 'player_left', jsonb_build_object('nickname', me.nickname), me.id);
  if me.is_host then
    select id, user_id into v_next, v_next_user
    from public.game_members
    where game_id = g.id and has_left = false
    order by case when role = 'referee' then 0 else 1 end, joined_at
    limit 1;
    if found then
      update public.game_members set is_host = false where game_id = g.id;
      update public.game_members set is_host = true where id = v_next;
      update public.games set host_id = v_next_user, updated_at = v_now, version = version + 1 where id = g.id;
      perform private.log_event(g.id, 'host_transferred', jsonb_build_object('nickname', (
        select nickname from public.game_members where id = v_next
      )), v_next);
    elsif g.phase not in ('finished', 'cancelled') then
      update public.games
      set phase = 'cancelled', finished_at = v_now, updated_at = v_now, version = version + 1
      where id = g.id;
    end if;
  end if;
  perform private.check_winner(g.id);
  return jsonb_build_object('ok', true);
end;
$fn$;

create or replace function public.end_game(p_code text)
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
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not (me.is_host or me.role = 'referee') then
    raise exception 'Only the host or a referee can end the game';
  end if;
  if g.phase not in ('finished', 'cancelled') then
    update public.games
    set phase = 'cancelled', finished_at = v_now, phase_ends_at = v_now, updated_at = v_now, version = version + 1
    where id = g.id;
    update public.jailbreak_attempts
    set status = 'cancelled', cancel_reason = 'ended', completed_at = v_now
    where game_id = g.id and status = 'in_progress';
    update public.tag_requests
    set status = 'cancelled', resolved_at = v_now
    where game_id = g.id and status in ('pending', 'disputed');
    perform private.log_event(g.id, 'cancelled', jsonb_build_object('by', me.nickname), me.id);
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.update_location(
  p_code text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision,
  p_recorded_at timestamptz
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
  v_recorded timestamptz;
  v_ready boolean;
  v_dist double precision;
begin
  perform private.assert_rate(v_uid, 'location', 40, 60);
  if p_lat is null or p_lat <> p_lat or p_lat < -85 or p_lat > 85
     or p_lng is null or p_lng <> p_lng or p_lng < -180 or p_lng > 180
     or p_accuracy is null or p_accuracy <> p_accuracy or p_accuracy < 0 or p_accuracy > 10000
  then
    raise exception 'That location reading was rejected';
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  if g.phase in ('finished', 'cancelled') then
    return private.build_state(g.id, v_uid);
  end if;

  v_recorded := least(coalesce(p_recorded_at, v_now), v_now);
  v_ready := p_accuracy <= 50 and v_recorded >= v_now - interval '15 seconds';
  insert into public.player_locations (member_id, game_id, user_id, lat, lng, accuracy_m, recorded_at, updated_at)
  values (me.id, g.id, v_uid, p_lat, p_lng, p_accuracy, v_recorded, v_now)
  on conflict (member_id) do update
    set lat = excluded.lat,
        lng = excluded.lng,
        accuracy_m = excluded.accuracy_m,
        recorded_at = excluded.recorded_at,
        updated_at = excluded.updated_at,
        game_id = excluded.game_id,
        user_id = excluded.user_id;

  if p_accuracy <= 40 then
    v_dist := private.haversine_m(p_lat, p_lng, g.center_lat, g.center_lng);
    if v_dist > g.radius_m then
      update public.game_members
      set location_ready = v_ready, outside_since = coalesce(outside_since, v_now)
      where id = me.id;
    else
      update public.game_members
      set location_ready = v_ready, outside_since = null
      where id = me.id;
    end if;
  else
    update public.game_members set location_ready = v_ready where id = me.id;
  end if;

  perform private.update_proximity(g.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.set_presence(p_code text, p_background boolean)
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
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members
  set background_ready = coalesce(p_background, false), last_seen_at = private.now()
  where id = me.id;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.request_tag(p_code text, p_runner_id uuid, p_key text)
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
  runner public.game_members%rowtype;
  hloc public.player_locations%rowtype;
  rloc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_dist double precision;
  v_limit double precision;
  v_existing uuid;
  v_hunter_fix boolean := false;
  v_runner_fix boolean := false;
begin
  perform private.assert_rate(v_uid, 'request_tag', 10, 60);
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 80 then
    raise exception 'Invalid tag request';
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  select * into me from public.game_members where id = me.id;

  select id into v_existing
  from public.tag_requests
  where game_id = g.id and idempotency_key = p_key;
  if found then
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase <> 'active' then
    raise exception 'You can only tag during the hunt';
  end if;
  if me.role <> 'hunter' or me.status <> 'active' then
    raise exception 'Only an active hunter can tag';
  end if;
  if p_runner_id = me.id then
    raise exception 'You cannot tag yourself';
  end if;
  select * into runner from public.game_members where id = p_runner_id and game_id = g.id for update;
  if not found or runner.has_left or runner.role <> 'runner' or runner.status <> 'active' then
    raise exception 'That runner is not available to tag';
  end if;

  select id into v_existing
  from public.tag_requests
  where game_id = g.id and hunter_member_id = me.id and runner_member_id = runner.id and status = 'pending';
  if found then
    return private.build_state(g.id, v_uid);
  end if;
  if exists (
    select 1 from public.tag_requests
    where hunter_member_id = me.id and status = 'pending'
  ) then
    raise exception 'You already have a tag waiting for an answer';
  end if;
  if exists (
    select 1 from public.tag_requests
    where hunter_member_id = me.id
      and status <> 'cancelled'
      and created_at > v_now - make_interval(secs => g.tag_cooldown_seconds)
  ) then
    raise exception 'Wait a moment before tagging again';
  end if;

  select * into hloc from public.player_locations where member_id = me.id;
  v_hunter_fix := found;
  select * into rloc from public.player_locations where member_id = runner.id;
  v_runner_fix := found;
  if not v_hunter_fix or not v_runner_fix
     or hloc.accuracy_m > 45 or rloc.accuracy_m > 45
     or hloc.updated_at < v_now - interval '20 seconds'
     or rloc.updated_at < v_now - interval '20 seconds'
  then
    raise exception 'GPS is not fresh enough to corroborate a tag';
  end if;
  v_dist := private.haversine_m(hloc.lat, hloc.lng, rloc.lat, rloc.lng);
  v_limit := least(80.0, g.tag_distance_m + hloc.accuracy_m + rloc.accuracy_m);
  if v_dist > v_limit then
    raise exception 'You are too far apart for GPS to corroborate that tag';
  end if;

  insert into public.tag_requests (
    game_id, hunter_member_id, runner_member_id, status, distance_m, idempotency_key, created_at, expires_at
  ) values (
    g.id, me.id, runner.id, 'pending', v_dist, p_key, v_now, v_now + interval '90 seconds'
  );
  perform private.log_event(
    g.id,
    'tag_requested',
    jsonb_build_object('hunter', me.nickname, 'runner', runner.nickname),
    me.id
  );
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.respond_tag(p_code text, p_tag_id uuid, p_decision text)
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
  t public.tag_requests%rowtype;
  v_hunter text;
begin
  perform private.assert_rate(v_uid, 'respond_tag', 20, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = private.now() where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  select * into t from public.tag_requests where id = p_tag_id and game_id = g.id for update;
  if not found then
    raise exception 'Tag not found';
  end if;
  if t.runner_member_id <> me.id then
    raise exception 'Only the tagged runner can answer';
  end if;
  if p_decision = 'accept' then
    if t.status <> 'pending' then
      raise exception 'This tag was already resolved';
    end if;
    perform private.apply_tag(t.id);
  elsif p_decision = 'dispute' then
    if t.status <> 'pending' then
      raise exception 'This tag was already resolved';
    end if;
    update public.tag_requests set status = 'disputed' where id = t.id;
    select nickname into v_hunter from public.game_members where id = t.hunter_member_id;
    perform private.log_event(
      g.id,
      'tag_disputed',
      jsonb_build_object('hunter', v_hunter, 'runner', me.nickname),
      me.id
    );
  else
    raise exception 'Answer accept or dispute';
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.resolve_tag(p_code text, p_tag_id uuid, p_decision text)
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
  t public.tag_requests%rowtype;
  v_now timestamptz := private.now();
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not (me.is_host or me.role = 'referee') then
    raise exception 'Only the host or a referee can resolve a tag';
  end if;
  perform private.advance(g.id);
  select * into t from public.tag_requests where id = p_tag_id and game_id = g.id for update;
  if not found then
    raise exception 'Tag not found';
  end if;
  if p_decision = 'confirm' then
    perform private.apply_tag(t.id);
  elsif p_decision = 'reject' then
    if t.status not in ('pending', 'disputed') then
      raise exception 'This tag was already resolved';
    end if;
    update public.tag_requests
    set status = 'rejected', resolved_at = v_now, resolved_by = v_uid
    where id = t.id;
    perform private.log_event(g.id, 'tag_rejected', jsonb_build_object('tag', t.id::text), me.id);
  else
    raise exception 'Resolve with confirm or reject';
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.start_jailbreak(p_code text)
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
  loc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_dist double precision;
begin
  perform private.assert_rate(v_uid, 'jailbreak', 20, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  select * into me from public.game_members where id = me.id;
  if exists (
    select 1 from public.jailbreak_attempts
    where game_id = g.id and member_id = me.id and status = 'in_progress'
  ) then
    return private.build_state(g.id, v_uid);
  end if;
  if g.phase <> 'active' or g.mode <> 'classic' or not g.jailbreak_enabled then
    raise exception 'Jailbreaks are not available';
  end if;
  if me.role <> 'runner' or me.status <> 'active' then
    raise exception 'Only a free runner can start a jailbreak';
  end if;
  if not exists (
    select 1 from public.game_members
    where game_id = g.id and status = 'jailed' and has_left = false
  ) then
    raise exception 'Nobody is in jail';
  end if;
  select * into loc from public.player_locations where member_id = me.id;
  if not found or loc.accuracy_m > 20 or loc.updated_at < v_now - interval '12 seconds' then
    raise exception 'Get a fresh GPS fix inside the jail';
  end if;
  v_dist := private.haversine_m(loc.lat, loc.lng, g.jail_lat, g.jail_lng);
  if v_dist > g.jail_radius_m or v_dist + loc.accuracy_m > g.jail_radius_m + 8 then
    raise exception 'You have to be inside the jail';
  end if;
  insert into public.jailbreak_attempts (game_id, member_id, status, started_at, ends_at)
  values (
    g.id, me.id, 'in_progress', v_now,
    v_now + make_interval(secs => g.jailbreak_hold_seconds)
  );
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.cancel_jailbreak(p_code text)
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
begin
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  update public.jailbreak_attempts
  set status = 'cancelled', cancel_reason = 'released', completed_at = v_now
  where game_id = g.id and member_id = me.id and status = 'in_progress';
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.get_game_state(p_code text)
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
begin
  perform private.assert_rate(v_uid, 'state', 240, 60);
  if random() < 0.02 then
    perform private.cleanup();
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = private.now() where id = me.id;
  perform private.advance(g.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.list_my_games()
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  v_result jsonb;
begin
  perform private.assert_rate(v_uid, 'list_games', 60, 60);
  select coalesce(jsonb_agg(jsonb_build_object(
    'code', g.code,
    'phase', g.phase,
    'mode', g.mode,
    'nickname', m.nickname,
    'role', m.role,
    'createdAt', g.created_at
  ) order by g.created_at desc), '[]'::jsonb)
  into v_result
  from public.game_members m
  join public.games g on g.id = m.game_id
  where m.user_id = v_uid
    and m.has_left = false
    and g.phase in ('lobby', 'head_start', 'active', 'paused');
  return v_result;
end;
$fn$;

create or replace function public.create_rematch(p_code text)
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
  v_new_id uuid;
  v_new_code text;
  v_now timestamptz := private.now();
  v_host uuid;
  i integer;
begin
  perform private.assert_rate(v_uid, 'rematch', 10, 600);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can start a rematch';
  end if;
  if g.phase not in ('finished', 'cancelled') then
    raise exception 'Finish the game before a rematch';
  end if;
  if g.rematch_code is not null then
    return private.build_state((select id from public.games where code = g.rematch_code), v_uid);
  end if;

  for i in 1..12 loop
    v_new_code := private.make_code(6);
    begin
      insert into public.games (
        code, host_id, mode, center_lat, center_lng, radius_m, jail_lat, jail_lng,
        hunter_count, max_players, head_start_seconds, duration_seconds,
        ping_interval_seconds, ping_radius_m, jailbreak_enabled, jailbreak_hold_seconds,
        created_at, updated_at, expires_at
      ) values (
        v_new_code, g.host_id, g.mode, g.center_lat, g.center_lng, g.radius_m, g.jail_lat, g.jail_lng,
        g.hunter_count, g.max_players, g.head_start_seconds, g.duration_seconds,
        g.ping_interval_seconds, g.ping_radius_m, g.jailbreak_enabled, g.jailbreak_hold_seconds,
        v_now, v_now, v_now + interval '12 hours'
      )
      returning id into v_new_id;
      exit;
    exception
      when unique_violation then
        v_new_id := null;
    end;
  end loop;
  if v_new_id is null then
    raise exception 'Could not create a rematch code';
  end if;

  insert into public.game_members (
    game_id, user_id, nickname, avatar, role, is_host, status, last_seen_at, joined_at
  )
  select
    v_new_id, user_id, nickname, avatar,
    case when role = 'referee' then 'referee' else 'runner' end,
    is_host, 'active', v_now, v_now
  from public.game_members
  where game_id = g.id and has_left = false;

  update public.game_members
  set role = 'hunter'
  where id in (
    select nm.id
    from public.game_members nm
    join public.game_members oldm
      on oldm.user_id = nm.user_id and oldm.game_id = g.id and oldm.has_left = false
    where nm.game_id = v_new_id and nm.role <> 'referee'
    order by case when oldm.role = 'runner' then 0 else 1 end, random()
    limit g.hunter_count
  );

  if (select count(*) from public.game_members where game_id = v_new_id and role = 'hunter') < 1
     or (select count(*) from public.game_members where game_id = v_new_id and role = 'runner') < 1
  then
    raise exception 'Not enough players to rotate roles';
  end if;

  select user_id into v_host from public.game_members where game_id = v_new_id and is_host limit 1;
  update public.games set host_id = coalesce(v_host, g.host_id) where id = v_new_id;
  update public.games set rematch_code = v_new_code, updated_at = v_now where id = g.id;
  perform private.log_event(g.id, 'rematch', jsonb_build_object('code', v_new_code), me.id);
  perform private.log_event(v_new_id, 'game_created', jsonb_build_object('mode', g.mode), null);
  return private.build_state(v_new_id, v_uid);
end;
$fn$;

create or replace function public.register_push_token(p_token text, p_platform text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
begin
  if p_platform not in ('ios', 'android') or p_token is null or length(p_token) < 8 or length(p_token) > 300 then
    raise exception 'Invalid push token';
  end if;
  insert into public.push_tokens (user_id, token, platform, updated_at)
  values (v_uid, p_token, p_platform, private.now())
  on conflict (user_id, token) do update
    set platform = excluded.platform, updated_at = excluded.updated_at;
  return jsonb_build_object('ok', true);
end;
$fn$;

-- 0004_security.sql
-- Row level security, grants, and realtime. Raw locations stay private.

alter table public.games enable row level security;
alter table public.game_members enable row level security;
alter table public.player_locations enable row level security;
alter table public.player_locations force row level security;
alter table public.ping_reveals enable row level security;
alter table public.ping_reveals force row level security;
alter table public.tag_requests enable row level security;
alter table public.jailbreak_attempts enable row level security;
alter table public.game_events enable row level security;
alter table public.join_requests enable row level security;
alter table public.push_tokens enable row level security;

revoke all on table public.games from public, anon, authenticated;
revoke all on table public.game_members from public, anon, authenticated;
revoke all on table public.player_locations from public, anon, authenticated;
revoke all on table public.ping_reveals from public, anon, authenticated;
revoke all on table public.tag_requests from public, anon, authenticated;
revoke all on table public.jailbreak_attempts from public, anon, authenticated;
revoke all on table public.game_events from public, anon, authenticated;
revoke all on table public.join_requests from public, anon, authenticated;
revoke all on table public.push_tokens from public, anon, authenticated;

grant select on table public.games to authenticated;
grant select on table public.game_members to authenticated;
grant select on table public.player_locations to authenticated;
grant select on table public.ping_reveals to authenticated;
grant select on table public.tag_requests to authenticated;
grant select on table public.jailbreak_attempts to authenticated;
grant select on table public.game_events to authenticated;
grant select on table public.join_requests to authenticated;

create policy games_select on public.games
for select to authenticated
using (
  host_id = auth.uid()
  or exists (
    select 1 from public.game_members m
    where m.game_id = games.id and m.user_id = auth.uid() and m.has_left = false
  )
);

create policy members_select on public.game_members
for select to authenticated
using (
  exists (
    select 1 from public.game_members me
    where me.game_id = game_members.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
  )
);

create policy locations_own_select on public.player_locations
for select to authenticated
using (user_id = auth.uid());

create policy reveals_hunter_select on public.ping_reveals
for select to authenticated
using (
  exists (
    select 1 from public.game_members me
    where me.game_id = ping_reveals.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
      and me.role in ('hunter', 'referee')
  )
);

create policy tags_party_select on public.tag_requests
for select to authenticated
using (
  exists (
    select 1 from public.game_members me
    where me.game_id = tag_requests.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
      and (
        me.id = tag_requests.hunter_member_id
        or me.id = tag_requests.runner_member_id
        or me.is_host
        or me.role = 'referee'
      )
  )
);

create policy jailbreaks_party_select on public.jailbreak_attempts
for select to authenticated
using (
  exists (
    select 1 from public.game_members me
    where me.game_id = jailbreak_attempts.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
      and (
        me.id = jailbreak_attempts.member_id
        or me.is_host
        or me.role = 'referee'
      )
  )
);

create policy events_member_select on public.game_events
for select to authenticated
using (
  exists (
    select 1 from public.game_members me
    where me.game_id = game_events.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
  )
);

create policy joins_party_select on public.join_requests
for select to authenticated
using (
  user_id = auth.uid()
  or exists (
    select 1 from public.game_members me
    where me.game_id = join_requests.game_id
      and me.user_id = auth.uid()
      and me.has_left = false
      and (me.is_host or me.role = 'referee')
  )
);

alter table public.games replica identity full;
alter table public.game_events replica identity full;
alter table public.tag_requests replica identity full;
alter table public.join_requests replica identity full;

do $pub$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'games'
    ) then
      alter publication supabase_realtime add table public.games;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'game_events'
    ) then
      alter publication supabase_realtime add table public.game_events;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'tag_requests'
    ) then
      alter publication supabase_realtime add table public.tag_requests;
    end if;
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'join_requests'
    ) then
      alter publication supabase_realtime add table public.join_requests;
    end if;
  end if;
end
$pub$;

do $grant$
declare
  r record;
begin
  for r in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.signature);
    execute format('grant execute on function %s to authenticated', r.signature);
  end loop;

  for r in
    select p.oid::regprocedure as signature
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'private'
      and p.prokind = 'f'
  loop
    execute format('revoke all on function %s from public, anon, authenticated', r.signature);
  end loop;
end
$grant$;

-- 0005_members_rls.sql
-- Incremental fix for game_members row-level security.
-- 0004 let members_select query game_members, and Postgres re-entered that
-- policy until it raised "infinite recursion detected in policy".
-- Safe to run again on a database that already has 0001–0004.
-- Do not re-run 0001–0004.

create or replace function private.is_game_member(p_game_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $fn$
  select exists (
    select 1
    from public.game_members
    where game_id = p_game_id
      and user_id = auth.uid()
      and has_left = false
  );
$fn$;

alter function private.is_game_member(uuid) set row_security = off;

revoke all on function private.is_game_member(uuid) from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_game_member(uuid) to authenticated;

drop policy if exists members_select on public.game_members;
create policy members_select on public.game_members
for select to authenticated
using (private.is_game_member(game_id));

drop policy if exists games_select on public.games;
create policy games_select on public.games
for select to authenticated
using (
  host_id = auth.uid()
  or private.is_game_member(id)
);

drop policy if exists events_member_select on public.game_events;
create policy events_member_select on public.game_events
for select to authenticated
using (private.is_game_member(game_id));

-- 0006_powerups.sql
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

-- 0007_tag_expiry_message.sql
-- Clearer answer when a tag has already expired.
-- Run only after 0001 through 0006. Do not re-run those files.
-- The live audit saw respond_tag say "already resolved" after expire_tags
-- had set the row to expired. This tells the runner the tag expired.

create or replace function public.respond_tag(p_code text, p_tag_id uuid, p_decision text)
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
  t public.tag_requests%rowtype;
  v_hunter text;
begin
  perform private.assert_rate(v_uid, 'respond_tag', 20, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = private.now() where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  select * into t from public.tag_requests where id = p_tag_id and game_id = g.id for update;
  if not found then
    raise exception 'Tag not found';
  end if;
  if t.runner_member_id <> me.id then
    raise exception 'Only the tagged runner can answer';
  end if;
  if t.status = 'expired' then
    raise exception 'This tag expired';
  end if;
  if p_decision = 'accept' then
    if t.status <> 'pending' then
      raise exception 'This tag was already resolved';
    end if;
    perform private.apply_tag(t.id);
  elsif p_decision = 'dispute' then
    if t.status <> 'pending' then
      raise exception 'This tag was already resolved';
    end if;
    update public.tag_requests set status = 'disputed' where id = t.id;
    select nickname into v_hunter from public.game_members where id = t.hunter_member_id;
    perform private.log_event(
      g.id,
      'tag_disputed',
      jsonb_build_object('hunter', v_hunter, 'runner', me.nickname),
      me.id
    );
  else
    raise exception 'Answer accept or dispute';
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

revoke all on function public.respond_tag(text, uuid, text) from public, anon;
grant execute on function public.respond_tag(text, uuid, text) to authenticated;

-- 0008_infection_live.sql
-- Infection is the only mode for new games.
-- Hunters receive live runner coordinates after the head start.
-- Runners receive fellow runners and proximity only. Never hunter coordinates.
-- Run this file once, after 0007. Do not re-run 0001 through 0007.
-- Existing classic rows, jail tables, and jail functions stay in place.

create or replace function private.enforce_infection_game()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $fn$
begin
  if tg_op = 'INSERT' then
    if coalesce(current_setting('hunt.allow_classic', true), '') is distinct from 'on' then
      new.mode := 'infection';
      new.jailbreak_enabled := false;
    end if;
  elsif new.mode is distinct from old.mode
    and coalesce(current_setting('hunt.allow_classic', true), '') is distinct from 'on'
  then
    new.mode := 'infection';
    new.jailbreak_enabled := false;
  end if;

  if new.mode = 'infection' then
    new.jailbreak_enabled := false;
    new.powerups_enabled := false;
  end if;
  return new;
end;
$fn$;

drop trigger if exists hunt_enforce_infection on public.games;
create trigger hunt_enforce_infection
before insert or update on public.games
for each row
execute function private.enforce_infection_game();

revoke all on function private.enforce_infection_game() from public, anon, authenticated;

alter function public.activate_powerup(text, text) rename to activate_powerup_core;
alter function public.collect_powerup(text, uuid, text) rename to collect_powerup_core;
revoke all on function public.activate_powerup_core(text, text) from public, anon, authenticated;
revoke all on function public.collect_powerup_core(text, uuid, text) from public, anon, authenticated;

create or replace function public.activate_powerup(p_code text, p_key text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  g public.games%rowtype;
begin
  g := private.lock_game(p_code);
  if g.mode = 'infection' then
    raise exception 'Power-ups are off for infection matches';
  end if;
  return public.activate_powerup_core(p_code, p_key);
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
  g public.games%rowtype;
begin
  g := private.lock_game(p_code);
  if g.mode = 'infection' then
    raise exception 'Power-ups are off for infection matches';
  end if;
  return public.collect_powerup_core(p_code, p_pickup_id, p_key);
end;
$fn$;

revoke all on function public.activate_powerup(text, text) from public, anon;
revoke all on function public.collect_powerup(text, uuid, text) from public, anon;
grant execute on function public.activate_powerup(text, text) to authenticated;
grant execute on function public.collect_powerup(text, uuid, text) to authenticated;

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
  v_tracks jsonb := '[]'::jsonb;
  v_reveals jsonb;
  v_kind text;
  v_uses integer := 0;
  v_live boolean;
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
    'kind', case when g.mode = 'infection' then null else v_kind end,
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
  where p.game_id = g.id
    and p.collected_at is null
    and p.expires_at > v_now
    and g.powerups_enabled
    and g.mode <> 'infection'
    and g.phase = 'active';

  if me.role = 'runner' and g.mode <> 'infection' then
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

  if me.role = 'hunter' and g.mode <> 'infection' then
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

  v_live := g.mode = 'infection' and g.phase in ('head_start', 'active', 'paused');
  if g.mode = 'infection' and not v_live then
    base := jsonb_set(base, '{teammates}', '[]'::jsonb);
    base := jsonb_set(base, '{reveals}', '[]'::jsonb);
    base := jsonb_set(base, '{refereeLocations}', '[]'::jsonb);
    v_tracks := '[]'::jsonb;
    v_recon := 'null'::jsonb;
  elsif v_live then
    select coalesce(jsonb_agg(jsonb_build_object(
      'memberId', r.id,
      'nickname', r.nickname,
      'role', r.role,
      'status', r.status,
      'lat', rl.lat,
      'lng', rl.lng,
      'accuracyM', rl.accuracy_m,
      'ageSeconds', greatest(0, floor(extract(epoch from (v_now - rl.updated_at)))::integer),
      'stale', rl.updated_at < v_now - interval '15 seconds' or rl.accuracy_m > 50 or r.status <> 'active',
      'connected', r.status = 'active' and coalesce(r.last_seen_at > v_now - interval '20 seconds', false)
    ) order by r.nickname), '[]'::jsonb)
    into v_tracks
    from public.game_members r
    join public.player_locations rl on rl.member_id = r.id
    where r.game_id = g.id
      and r.id <> me.id
      and r.has_left = false
      and r.status in ('active', 'disconnected')
      and rl.updated_at >= v_now - interval '2 minutes'
      and (
        (me.role = 'hunter' and r.role = 'runner' and g.phase in ('active', 'paused'))
        or (me.role = 'referee' and r.role = 'hunter' and g.phase in ('head_start', 'active', 'paused'))
        or (me.role = 'referee' and r.role = 'runner' and g.phase in ('active', 'paused'))
      );

    if g.phase = 'head_start' then
      base := jsonb_set(
        base,
        '{refereeLocations}',
        coalesce((
          select jsonb_agg(elem)
          from jsonb_array_elements(coalesce(base -> 'refereeLocations', '[]'::jsonb)) elem
          where elem ->> 'role' = 'hunter'
        ), '[]'::jsonb)
      );
    end if;
  end if;

  if me.role = 'runner' then
    base := jsonb_set(base, '{reveals}', '[]'::jsonb);
    base := jsonb_set(base, '{refereeLocations}', '[]'::jsonb);
    v_recon := 'null'::jsonb;
    v_extra := '[]'::jsonb;
    v_tracks := coalesce((
      select jsonb_agg(elem)
      from jsonb_array_elements(coalesce(v_tracks, '[]'::jsonb)) elem
      where elem ->> 'role' = 'runner'
    ), '[]'::jsonb);
    base := jsonb_set(
      base,
      '{teammates}',
      coalesce((
        select jsonb_agg(elem)
        from jsonb_array_elements(coalesce(base -> 'teammates', '[]'::jsonb)) elem
        where elem ->> 'role' is distinct from 'hunter'
      ), '[]'::jsonb)
    );
  end if;

  if g.mode = 'infection' and g.phase in ('finished', 'cancelled', 'lobby') then
    v_tracks := '[]'::jsonb;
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

  v_reveals := case
    when g.mode = 'infection' or me.role = 'runner' then '[]'::jsonb
    else coalesce(base -> 'reveals', '[]'::jsonb) || coalesce(v_extra, '[]'::jsonb)
  end;

  return jsonb_set(
    jsonb_set(
      jsonb_set(base, '{reveals}', v_reveals),
      '{game}',
      (base -> 'game') || jsonb_build_object(
        'powerupsEnabled', g.mode <> 'infection' and g.powerups_enabled,
        'pingStart', g.ping_start,
        'pingStartMinutes', g.ping_start_minutes,
        'pingStartCaptures', g.ping_start_captures,
        'revealsOpen', g.mode <> 'infection' and (g.next_ping_at is not null or g.ping_cycle > 0),
        'powerupUsesMax', g.powerup_max_uses,
        'powerupCollectRadiusM', g.powerup_collect_radius_m
      )
    ),
    '{teammates}',
    coalesce(base -> 'teammates', '[]'::jsonb)
  ) || jsonb_build_object(
    'inventory', v_inventory,
    'pickups', case when g.mode = 'infection' then '[]'::jsonb else coalesce(v_pickups, '[]'::jsonb) end,
    'recon', coalesce(v_recon, 'null'::jsonb),
    'events', coalesce(v_events, '[]'::jsonb),
    'tracks', coalesce(v_tracks, '[]'::jsonb)
  );
end;
$fn$;

revoke all on function private.build_state(uuid, uuid) from public, anon, authenticated;

-- 0009_reliability.sql
-- Reliability fixes for infection matches.
-- Run once after 0008. Do not re-run 0001 through 0008.
-- Location uploads store the sample time, ignore older retries, and stop when the match is over.
-- A tag with weak GPS becomes a host review. It does not capture anyone.

create or replace function public.update_location(
  p_code text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision,
  p_recorded_at timestamptz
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
  v_recorded timestamptz;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_ready boolean;
  v_dist double precision;
  v_wrote boolean := false;
begin
  perform private.assert_rate(v_uid, 'location', 40, 60);
  if p_lat is null or p_lat <> p_lat or p_lat < -85 or p_lat > 85
     or p_lng is null or p_lng <> p_lng or p_lng < -180 or p_lng > 180
     or p_accuracy is null or p_accuracy <> p_accuracy or p_accuracy <= 0 or p_accuracy > 100
  then
    raise exception 'That location reading was rejected';
  end if;
  if length(v_code) < 4 then
    raise exception 'Enter the 6-character game code';
  end if;

  select * into g from public.games where code = v_code;
  if not found then
    raise exception 'No game found for that code';
  end if;
  select * into me
  from public.game_members
  where game_id = g.id and user_id = v_uid and has_left = false;
  if not found then
    raise exception 'You are not in this game';
  end if;
  if g.phase in ('finished', 'cancelled') then
    raise exception 'This game is over';
  end if;

  update public.game_members set last_seen_at = v_now where id = me.id;

  v_recorded := coalesce(p_recorded_at, v_now);
  if v_recorded <> v_recorded then
    raise exception 'That location reading was rejected';
  end if;
  if v_recorded > v_now + interval '20 seconds' then
    raise exception 'That location clock is too far ahead';
  end if;
  if v_recorded > v_now then
    v_recorded := v_now;
  end if;
  if v_recorded < v_now - interval '30 seconds' then
    raise exception 'That location fix is stale';
  end if;

  with wrote as (
    insert into public.player_locations (member_id, game_id, user_id, lat, lng, accuracy_m, recorded_at, updated_at)
    values (me.id, g.id, v_uid, p_lat, p_lng, p_accuracy, v_recorded, v_recorded)
    on conflict (member_id) do update
      set lat = excluded.lat,
          lng = excluded.lng,
          accuracy_m = excluded.accuracy_m,
          recorded_at = excluded.recorded_at,
          updated_at = excluded.recorded_at,
          game_id = excluded.game_id,
          user_id = excluded.user_id
      where public.player_locations.recorded_at <= excluded.recorded_at
    returning member_id
  )
  select exists(select 1 from wrote) into v_wrote;

  if v_wrote then
    v_ready := p_accuracy <= 50 and v_recorded >= v_now - interval '20 seconds';
    if p_accuracy <= 50 then
      v_dist := private.haversine_m(p_lat, p_lng, g.center_lat, g.center_lng);
      if v_dist > g.radius_m then
        update public.game_members
        set location_ready = v_ready, outside_since = coalesce(outside_since, v_now)
        where id = me.id;
      else
        update public.game_members
        set location_ready = v_ready, outside_since = null
        where id = me.id;
      end if;
    else
      update public.game_members set location_ready = false where id = me.id;
    end if;
  end if;

  return jsonb_build_object(
    'accepted', v_wrote,
    'tracking', 'active',
    'recordedAt', v_recorded
  );
end;
$fn$;

create or replace function private.apply_tag(p_tag_id uuid)
returns void
language plpgsql
volatile
set search_path = pg_catalog, public
as $fn$
declare
  t public.tag_requests%rowtype;
  g public.games%rowtype;
  hunter public.game_members%rowtype;
  runner public.game_members%rowtype;
  v_now timestamptz := private.now();
begin
  select * into t from public.tag_requests where id = p_tag_id for update;
  if not found then
    raise exception 'Tag not found';
  end if;
  if t.status not in ('pending', 'disputed') then
    raise exception 'This tag was already resolved';
  end if;
  if t.expires_at <= v_now then
    update public.tag_requests set status = 'expired', resolved_at = v_now where id = t.id;
    raise exception 'This tag expired';
  end if;

  select * into g from public.games where id = t.game_id for update;
  if g.phase <> 'active' then
    raise exception 'Tags are frozen right now';
  end if;
  select * into hunter from public.game_members where id = t.hunter_member_id for update;
  select * into runner from public.game_members where id = t.runner_member_id for update;
  if hunter.role <> 'hunter' or hunter.status <> 'active' or hunter.has_left then
    raise exception 'The hunter can no longer tag';
  end if;
  if runner.role <> 'runner' or runner.status <> 'active' or runner.has_left then
    raise exception 'That runner is no longer free';
  end if;

  if g.mode = 'infection' then
    update public.game_members set role = 'hunter', status = 'active' where id = runner.id;
  else
    update public.game_members set status = 'jailed' where id = runner.id;
  end if;

  update public.jailbreak_attempts
  set status = 'cancelled', cancel_reason = 'tagged', completed_at = v_now
  where member_id = runner.id and status = 'in_progress';

  update public.tag_requests
  set status = 'accepted', resolved_at = v_now, resolved_by = auth.uid()
  where id = t.id;

  update public.tag_requests
  set status = 'cancelled', resolved_at = v_now
  where game_id = g.id
    and runner_member_id = runner.id
    and id <> t.id
    and status in ('pending', 'disputed');

  perform private.log_event(
    g.id,
    'tag_confirmed',
    jsonb_build_object('hunter', hunter.nickname, 'runner', runner.nickname, 'mode', g.mode),
    hunter.id
  );
  perform private.check_winner(g.id);
end;
$fn$;

create or replace function public.request_tag(p_code text, p_runner_id uuid, p_key text)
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
  runner public.game_members%rowtype;
  hloc public.player_locations%rowtype;
  rloc public.player_locations%rowtype;
  v_now timestamptz := private.now();
  v_dist double precision;
  v_limit double precision;
  v_existing uuid;
  v_fresh boolean;
begin
  perform private.assert_rate(v_uid, 'request_tag', 10, 60);
  if p_key is null or length(trim(p_key)) < 8 or length(p_key) > 80 then
    raise exception 'Invalid tag request';
  end if;
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  update public.game_members set last_seen_at = v_now where id = me.id;
  perform private.advance(g.id);
  select * into g from public.games where id = g.id;
  select * into me from public.game_members where id = me.id;

  select id into v_existing
  from public.tag_requests
  where game_id = g.id and idempotency_key = p_key;
  if found then
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase <> 'active' then
    raise exception 'You can only tag during the hunt';
  end if;
  if me.role <> 'hunter' or me.status <> 'active' then
    raise exception 'Only an active hunter can tag';
  end if;
  if p_runner_id = me.id then
    raise exception 'You cannot tag yourself';
  end if;
  select * into runner from public.game_members where id = p_runner_id and game_id = g.id for update;
  if not found or runner.has_left or runner.role <> 'runner' or runner.status <> 'active' then
    raise exception 'That runner is not available to tag';
  end if;

  select id into v_existing
  from public.tag_requests
  where game_id = g.id and hunter_member_id = me.id and runner_member_id = runner.id and status in ('pending', 'disputed');
  if found then
    return private.build_state(g.id, v_uid);
  end if;
  if exists (
    select 1 from public.tag_requests
    where hunter_member_id = me.id and status = 'pending'
  ) then
    raise exception 'You already have a tag waiting for an answer';
  end if;
  if exists (
    select 1 from public.tag_requests
    where hunter_member_id = me.id
      and status <> 'cancelled'
      and created_at > v_now - make_interval(secs => g.tag_cooldown_seconds)
  ) then
    raise exception 'Wait a moment before tagging again';
  end if;

  select * into hloc from public.player_locations where member_id = me.id;
  select * into rloc from public.player_locations where member_id = runner.id;
  v_fresh := hloc.member_id is not null
    and rloc.member_id is not null
    and hloc.accuracy_m <= 45
    and rloc.accuracy_m <= 45
    and hloc.recorded_at >= v_now - interval '20 seconds'
    and rloc.recorded_at >= v_now - interval '20 seconds';

  if v_fresh then
    v_dist := private.haversine_m(hloc.lat, hloc.lng, rloc.lat, rloc.lng);
    v_limit := least(80.0, g.tag_distance_m + hloc.accuracy_m + rloc.accuracy_m);
    if v_dist > v_limit then
      raise exception 'You are too far apart for GPS to corroborate that tag';
    end if;
    insert into public.tag_requests (
      game_id, hunter_member_id, runner_member_id, status, distance_m, idempotency_key, created_at, expires_at
    ) values (
      g.id, me.id, runner.id, 'pending', v_dist, p_key, v_now, v_now + interval '90 seconds'
    );
    perform private.log_event(
      g.id, 'tag_requested',
      jsonb_build_object('hunter', me.nickname, 'runner', runner.nickname),
      me.id
    );
  else
    insert into public.tag_requests (
      game_id, hunter_member_id, runner_member_id, status, distance_m, idempotency_key, created_at, expires_at
    ) values (
      g.id, me.id, runner.id, 'disputed', null, p_key, v_now, v_now + interval '90 seconds'
    );
    perform private.log_event(
      g.id, 'tag_review',
      jsonb_build_object('hunter', me.nickname, 'runner', runner.nickname),
      me.id
    );
  end if;
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.start_game(p_code text)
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
  v_hunters integer;
  v_runners integer;
  v_unready integer;
  v_now timestamptz := private.now();
begin
  perform private.assert_rate(v_uid, 'start_game', 20, 60);
  g := private.lock_game(p_code);
  me := private.must_member(g.id);
  if not me.is_host then
    raise exception 'Only the host can start the game';
  end if;
  if g.phase <> 'lobby' then
    return private.build_state(g.id, v_uid);
  end if;
  select
    count(*) filter (where role = 'hunter')::integer,
    count(*) filter (where role = 'runner')::integer
  into v_hunters, v_runners
  from public.game_members
  where game_id = g.id and has_left = false;
  if v_hunters = 0 then
    raise exception 'Assign hunters, or tap randomize, before starting';
  end if;
  if v_runners = 0 then
    raise exception 'Add at least one runner before starting';
  end if;
  if v_hunters <> g.hunter_count then
    raise exception 'This game is set for % hunters but % are assigned', g.hunter_count, v_hunters;
  end if;

  if g.mode = 'infection' then
    select count(*) into v_unready
    from public.game_members m
    left join public.player_locations l on l.member_id = m.id
    where m.game_id = g.id
      and m.has_left = false
      and m.role in ('hunter', 'runner')
      and (
        l.member_id is null
        or l.accuracy_m > 50
        or l.accuracy_m <= 0
        or l.recorded_at < v_now - interval '45 seconds'
      );
    if v_unready > 0 then
      raise exception 'Every hunter and runner needs a fresh GPS fix before the hunt starts';
    end if;
  end if;

  update public.game_members
  set status = 'active', proximity = 'unknown', outside_since = null
  where game_id = g.id and has_left = false;

  if g.head_start_seconds > 0 then
    update public.games
    set phase = 'head_start',
        started_at = v_now,
        head_start_ends_at = v_now + make_interval(secs => g.head_start_seconds),
        phase_ends_at = v_now + make_interval(secs => g.head_start_seconds),
        next_ping_at = null,
        expires_at = v_now + interval '12 hours',
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  else
    update public.games
    set phase = 'active',
        started_at = v_now,
        game_ends_at = v_now + make_interval(secs => g.duration_seconds),
        phase_ends_at = v_now + make_interval(secs => g.duration_seconds),
        next_ping_at = v_now,
        expires_at = v_now + interval '12 hours',
        updated_at = v_now,
        version = version + 1
    where id = g.id;
  end if;

  perform private.log_event(g.id, 'game_started', jsonb_build_object('mode', g.mode), me.id);
  perform private.advance(g.id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

create or replace function public.join_status(p_code text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_status text;
begin
  perform private.assert_rate(v_uid, 'join_status', 120, 60);
  select * into g from public.games where code = v_code;
  if not found then
    raise exception 'No game found for that code';
  end if;
  if exists (
    select 1 from public.game_members
    where game_id = g.id and user_id = v_uid and has_left = false
  ) then
    return jsonb_build_object('status', 'approved', 'code', g.code, 'message', 'You are in this game');
  end if;
  select status into v_status
  from public.join_requests
  where game_id = g.id and user_id = v_uid;
  if v_status = 'rejected' then
    return jsonb_build_object('status', 'rejected', 'code', g.code, 'message', 'The host declined this request');
  end if;
  if v_status = 'pending' then
    return jsonb_build_object('status', 'pending', 'code', g.code, 'message', 'The host has to approve you because the game has already started.');
  end if;
  return jsonb_build_object('status', 'none', 'code', g.code, 'message', null);
end;
$fn$;

revoke all on function public.join_status(text) from public, anon;
grant execute on function public.join_status(text) to authenticated;

create or replace function public.join_game(p_code text, p_nickname text, p_avatar text, p_agree boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = pg_catalog, public
as $fn$
declare
  v_uid uuid := private.require_user();
  g public.games%rowtype;
  m public.game_members%rowtype;
  v_name text;
  v_now timestamptz := private.now();
  v_count integer;
  v_member_id uuid;
  v_status text;
begin
  perform private.assert_rate(v_uid, 'join_game', 30, 600);
  if p_agree is not true then
    raise exception 'Agree to the safety rules to play';
  end if;
  v_name := private.clean_nickname(p_nickname);
  perform private.assert_avatar(p_avatar);
  g := private.lock_game(p_code);

  select * into m from public.game_members where game_id = g.id and user_id = v_uid;
  if found and not m.has_left then
    update public.game_members set last_seen_at = v_now where id = m.id;
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase in ('finished', 'cancelled') then
    if g.rematch_code is not null then
      raise exception 'This game is over. Join the rematch with code %', g.rematch_code;
    end if;
    raise exception 'This game is over';
  end if;

  if found and m.has_left and g.phase = 'lobby' then
    update public.game_members
    set has_left = false, nickname = v_name, avatar = p_avatar, role = 'runner',
        status = 'active', is_host = false, last_seen_at = v_now, proximity = 'unknown',
        location_ready = false, outside_since = null
    where id = m.id;
    perform private.log_event(g.id, 'player_joined', jsonb_build_object('nickname', v_name), m.id);
    return private.build_state(g.id, v_uid);
  end if;

  if g.phase <> 'lobby' then
    insert into public.join_requests (game_id, user_id, nickname, avatar, status, created_at)
    values (g.id, v_uid, v_name, p_avatar, 'pending', v_now)
    on conflict (game_id, user_id) do update
      set nickname = excluded.nickname,
          avatar = excluded.avatar,
          status = case when public.join_requests.status = 'rejected' then 'rejected' else 'pending' end,
          created_at = case when public.join_requests.status = 'rejected' then public.join_requests.created_at else excluded.created_at end
    returning status into v_status;
    if v_status = 'rejected' then
      return jsonb_build_object(
        'rejected', true,
        'code', g.code,
        'message', 'The host declined this request'
      );
    end if;
    perform private.log_event(g.id, 'join_requested', jsonb_build_object('nickname', v_name), null);
    return jsonb_build_object(
      'pending', true,
      'code', g.code,
      'message', 'The host has to approve you because the game has already started.'
    );
  end if;

  select count(*) into v_count from public.game_members where game_id = g.id and has_left = false;
  if v_count >= g.max_players then
    raise exception 'This game is full';
  end if;

  begin
    insert into public.game_members (
      game_id, user_id, nickname, avatar, role, is_host, status, last_seen_at, joined_at
    ) values (
      g.id, v_uid, v_name, p_avatar, 'runner', false, 'active', v_now, v_now
    )
    returning id into v_member_id;
  exception
    when unique_violation then
      if exists (
        select 1 from public.game_members
        where game_id = g.id and user_id = v_uid and has_left = false
      ) then
        return private.build_state(g.id, v_uid);
      end if;
      raise exception 'That nickname is already in this game';
  end;

  perform private.log_event(g.id, 'player_joined', jsonb_build_object('nickname', v_name), v_member_id);
  return private.build_state(g.id, v_uid);
end;
$fn$;

-- 0010_location_lock_order.sql
-- Stop the 30-player deadlock between location uploads and get_game_state.
-- Run once after 0009. Do not re-run earlier files.
-- update_location was locking a player row before the game row.
-- get_game_state locks the game row first, then player rows.
-- Those two orders deadlock under concurrent play.
-- This takes a shared game lock before any player write.

create or replace function public.update_location(
  p_code text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy double precision,
  p_recorded_at timestamptz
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
  v_recorded timestamptz;
  v_code text := upper(trim(coalesce(p_code, '')));
  v_ready boolean;
  v_dist double precision;
  v_wrote boolean := false;
begin
  perform private.assert_rate(v_uid, 'location', 40, 60);
  if p_lat is null or p_lat <> p_lat or p_lat < -85 or p_lat > 85
     or p_lng is null or p_lng <> p_lng or p_lng < -180 or p_lng > 180
     or p_accuracy is null or p_accuracy <> p_accuracy or p_accuracy <= 0 or p_accuracy > 100
  then
    raise exception 'That location reading was rejected';
  end if;
  if length(v_code) < 4 then
    raise exception 'Enter the 6-character game code';
  end if;

  select * into g from public.games where code = v_code for share;
  if not found then
    raise exception 'No game found for that code';
  end if;
  select * into me
  from public.game_members
  where game_id = g.id and user_id = v_uid and has_left = false;
  if not found then
    raise exception 'You are not in this game';
  end if;
  if g.phase in ('finished', 'cancelled') then
    raise exception 'This game is over';
  end if;

  update public.game_members set last_seen_at = v_now where id = me.id;

  v_recorded := coalesce(p_recorded_at, v_now);
  if v_recorded <> v_recorded then
    raise exception 'That location reading was rejected';
  end if;
  if v_recorded > v_now + interval '20 seconds' then
    raise exception 'That location clock is too far ahead';
  end if;
  if v_recorded > v_now then
    v_recorded := v_now;
  end if;
  if v_recorded < v_now - interval '30 seconds' then
    raise exception 'That location fix is stale';
  end if;

  with wrote as (
    insert into public.player_locations (member_id, game_id, user_id, lat, lng, accuracy_m, recorded_at, updated_at)
    values (me.id, g.id, v_uid, p_lat, p_lng, p_accuracy, v_recorded, v_recorded)
    on conflict (member_id) do update
      set lat = excluded.lat,
          lng = excluded.lng,
          accuracy_m = excluded.accuracy_m,
          recorded_at = excluded.recorded_at,
          updated_at = excluded.recorded_at,
          game_id = excluded.game_id,
          user_id = excluded.user_id
      where public.player_locations.recorded_at <= excluded.recorded_at
    returning member_id
  )
  select exists(select 1 from wrote) into v_wrote;

  if v_wrote then
    v_ready := p_accuracy <= 50 and v_recorded >= v_now - interval '20 seconds';
    if p_accuracy <= 50 then
      v_dist := private.haversine_m(p_lat, p_lng, g.center_lat, g.center_lng);
      if v_dist > g.radius_m then
        update public.game_members
        set location_ready = v_ready, outside_since = coalesce(outside_since, v_now)
        where id = me.id;
      else
        update public.game_members
        set location_ready = v_ready, outside_since = null
        where id = me.id;
      end if;
    else
      update public.game_members set location_ready = false where id = me.id;
    end if;
  end if;

  return jsonb_build_object(
    'accepted', v_wrote,
    'tracking', 'active',
    'recordedAt', v_recorded
  );
end;
$fn$;
