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
