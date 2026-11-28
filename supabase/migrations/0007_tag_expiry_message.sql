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
