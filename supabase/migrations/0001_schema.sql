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
