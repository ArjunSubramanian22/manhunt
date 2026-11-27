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
