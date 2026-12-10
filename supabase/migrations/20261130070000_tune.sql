-- Smoother, faster and a little tighter: the game in one request, two missing indexes,
-- access rules that look up the visitor once per query, and two functions closed down.

-- state, players and my own answer, read in one go. It runs with the caller's own rights.
create function public.game_snapshot() returns json
language sql stable set search_path = ''
as $$
  select json_build_object(
    'state', row_to_json(s),
    'players', coalesce((select json_agg(json_build_object('user_id', p.user_id, 'name', p.name, 'score', p.score)
                                         order by p.score desc, p.joined_at)
                         from public.players p), '[]'::json),
    'mine', public.my_answer(s.round))
  from public.game_state s
  where s.id = 1
$$;
revoke execute on function public.game_snapshot() from public, anon, authenticated;
grant execute on function public.game_snapshot() to authenticated;

create index corrections_created_by on public.corrections (created_by);
create index votes_user on public.votes (user_id);

-- (select ...) is worked out once for the whole query instead of once for every row
alter policy "see own votes" on public.votes
  using (user_id = (select auth.uid()));
alter policy "vote on shared messages" on public.votes
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.messages m where m.id = message_id and m.shared and not m.hidden));
alter policy "see own and shared messages" on public.messages
  using (user_id = (select auth.uid()) or (shared and not hidden));
alter policy "see own and approved corrections" on public.corrections
  using (created_by = (select auth.uid()) or approved or (select public.is_admin()));
alter policy "suggest a correction" on public.corrections
  with check (created_by = (select auth.uid()) and not approved);

-- only the vote trigger uses this
revoke execute on function public.count_vote() from public, anon, authenticated;

-- A fixed search path. A function that has one cannot be inlined, so the search below
-- now normalizes each sentence once instead of several times.
alter function public.normalize_hs(text) set search_path = '';

create or replace function public.closest_examples(query text, how_many integer default 30)
returns table (hassaniya text)
language sql stable set search_path = public, extensions
as $$
  select scored.hassaniya
  from (
    select e.hassaniya, similarity(public.normalize_hs(e.hassaniya), wanted.plain) as score
    from public.examples e,
         (select public.normalize_hs(query) as plain offset 0) wanted
    offset 0
  ) scored
  where scored.score > 0.08
  order by scored.score desc
  limit how_many
$$;
