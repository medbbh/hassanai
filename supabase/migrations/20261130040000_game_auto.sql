-- The game runs by itself: any player starts it, questions last 10 seconds, the answer shows
-- for 5 seconds, then the next question comes. No admin is needed to play.

alter table public.game_state alter column seconds set default 10;
update public.game_state
set seconds = 10, phase = 'lobby', round = 0, started_at = null, beginning = null, options = null,
    answered = 0, correct = null, meaning = null
where id = 1;

-- phones say "still here", so a question can close early and people who left drop out
alter table public.players add column last_seen timestamptz not null default now();

drop function public.host_next(text, integer);

create or replace function public.join_game(player_name text) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  clean text := btrim(regexp_replace(coalesce(player_name, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  if char_length(clean) < 1 or char_length(clean) > 20 then
    raise exception 'the name needs 1 to 20 letters' using errcode = '22023';
  end if;
  insert into public.players (user_id, name) values (auth.uid(), clean)
  on conflict (user_id) do update set name = excluded.name, last_seen = clock_timestamp();
end
$$;

-- Any player can start a game: from the lobby, 8 seconds after a game ended,
-- or if a game was left alone for a minute. Otherwise it does nothing.
create function public.start_game() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  state public.game_state;
begin
  select * into state from public.game_state where id = 1 for update;  -- always locked first
  update public.players set last_seen = clock_timestamp() where user_id = auth.uid();
  if not found then
    raise exception 'join the game first';
  end if;
  if state.phase <> 'lobby'
     and not (state.phase = 'end' and clock_timestamp() - state.started_at >= interval '8 seconds')
     and not (clock_timestamp() - state.started_at > interval '60 seconds') then
    return;
  end if;
  delete from public.game_answers where round >= 0;
  delete from public.players where last_seen < clock_timestamp() - interval '5 minutes';
  update public.players set score = 0 where score <> 0;
  perform public.game_ask(1);
end
$$;

-- Phones and the screen call this. The database decides from its own clock whether to move on,
-- so calling it early or often changes nothing.
create function public.game_tick() returns void
language plpgsql security definer set search_path = ''
as $$
declare
  state public.game_state;
  age numeric;
  everyone boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into state from public.game_state where id = 1 for update;  -- always locked first
  update public.players set last_seen = clock_timestamp()
  where user_id = auth.uid() and last_seen < clock_timestamp() - interval '5 seconds';
  if state.phase not in ('question', 'reveal') then
    return;
  end if;
  age := extract(epoch from (clock_timestamp() - state.started_at));

  if age > 60 then
    -- everybody left in the middle of a game
    delete from public.game_answers where round >= 0;
    update public.players set score = 0 where score <> 0;
    update public.game_state
    set phase = 'lobby', round = 0, started_at = null, beginning = null, options = null,
        answered = 0, correct = null, meaning = null
    where id = 1;
  elsif state.phase = 'question' then
    -- close when the time is up, or when everyone who is still here has answered
    everyone := state.answered > 0 and not exists (
      select 1 from public.players p
      where p.last_seen > clock_timestamp() - interval '15 seconds'
        and not exists (select 1 from public.game_answers a where a.user_id = p.user_id and a.round = state.round));
    if age >= state.seconds or everyone then
      update public.players p set score = p.score + a.points
      from public.game_answers a
      where a.user_id = p.user_id and a.round = state.round;
      update public.game_state g
      set phase = 'reveal', started_at = clock_timestamp(), correct = s.correct, meaning = s.meaning
      from public.game_secret s
      where g.id = 1 and s.id = 1;
    end if;
  elsif age >= 5 then
    if state.round < state.rounds then
      perform public.game_ask(state.round + 1);
    else
      update public.game_state set phase = 'end', started_at = clock_timestamp() where id = 1;
    end if;
  end if;
end
$$;

revoke execute on function public.start_game(), public.game_tick() from public, anon, authenticated;
grant execute on function public.start_game(), public.game_tick() to authenticated;
