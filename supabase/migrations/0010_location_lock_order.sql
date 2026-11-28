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
