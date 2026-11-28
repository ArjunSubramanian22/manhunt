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
