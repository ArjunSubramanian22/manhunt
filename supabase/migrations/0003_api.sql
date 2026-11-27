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
