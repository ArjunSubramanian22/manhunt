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
