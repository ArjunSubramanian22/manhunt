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
