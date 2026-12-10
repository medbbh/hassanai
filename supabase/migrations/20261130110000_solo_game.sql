-- Everyone plays their own game, and one ranking stays all the time.

-- the ranking: every player who joined, with their best score in one game (0 until they score)
insert into public.best_players (user_id, name, score, played_at)
select user_id, name, score, joined_at from public.players
on conflict (user_id) do nothing;
alter publication supabase_realtime add table public.best_players;

-- the one shared game goes away
drop function public.game_snapshot();
drop function public.my_answer(integer);
drop function public.game_tick();
drop function public.start_game();
drop function public.join_game(text);
drop function public.answer_game(integer, integer);
drop function public.game_ask(integer);
drop function public.server_time();
drop table public.game_answers;
drop table public.game_state;
drop table public.game_secret;
drop table public.players;
drop function public.save_best_players();
alter table public.game_proverbs drop column used;

-- one row per player: their own game. Only the functions below touch it,
-- so the right answer stays secret until the player answered or the time ran out.
create table public.solo_games (
  user_id uuid primary key references public.best_players (user_id) on delete cascade,
  phase text not null default 'idle' check (phase in ('idle', 'question', 'reveal', 'over')),
  round integer not null default 0,
  rounds integer not null default 7,
  seconds integer not null default 10,
  score integer not null default 0,
  proverb_id integer references public.game_proverbs (id) on delete set null,
  options text[],
  correct integer,
  choice integer,
  points integer not null default 0,
  asked_at timestamptz,
  asked integer[] not null default '{}',  -- proverbs this player already got
  shown text[] not null default '{}'      -- endings this player saw lately
);
alter table public.solo_games enable row level security;
revoke all on public.solo_games from anon, authenticated;
grant all on public.solo_games to service_role;

-- puts a player's next question in their game
create function public.solo_ask(player uuid, round_number integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  game public.solo_games;
  picked public.game_proverbs;
  choices text[];
begin
  select * into game from public.solo_games where user_id = player;
  -- a proverb comes back only after this player got all of them
  if not exists (select 1 from public.game_proverbs p where p.id <> all (game.asked)) then
    game.asked := '{}';
  end if;
  -- endings the player did not see lately come first
  select * into picked from public.game_proverbs p
  where p.id <> all (game.asked)
  order by p.ending = any (game.shown), random() limit 1;
  -- the right ending and three endings of other proverbs, shuffled
  select array_agg(x.ending order by random()) into choices
  from (
    (select picked.ending as ending)
    union all
    (select other.ending
     from (select distinct p.ending from public.game_proverbs p where p.ending <> picked.ending) other
     order by other.ending = any (game.shown), random() limit 3)
  ) x;
  game.shown := game.shown || choices;
  if cardinality(game.shown) > 48 then  -- "lately" means the last 12 questions
    game.shown := game.shown[cardinality(game.shown) - 47 : cardinality(game.shown)];
  end if;
  update public.solo_games
  set phase = 'question', round = round_number, proverb_id = picked.id, options = choices,
      correct = array_position(choices, picked.ending), choice = null, points = 0,
      asked_at = clock_timestamp(), asked = game.asked || picked.id, shown = game.shown
  where user_id = player;
end
$$;

-- what the signed in player may see now; every function below answers with it
create function public.game_view() returns json
language plpgsql security definer set search_path = ''
as $$
declare
  me public.best_players;
  game public.solo_games;
  proverb public.game_proverbs;
  revealed boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into me from public.best_players where user_id = auth.uid();
  if not found then
    return json_build_object('me', null, 'game', null);
  end if;
  select * into game from public.solo_games where user_id = auth.uid();
  select * into proverb from public.game_proverbs where id = game.proverb_id;
  revealed := coalesce(game.phase in ('reveal', 'over'), false);
  return json_build_object(
    'me', json_build_object('user_id', me.user_id, 'name', me.name, 'score', me.score),
    'game', json_build_object(
      'phase', coalesce(game.phase, 'idle'),
      'round', game.round,
      'rounds', game.rounds,
      'seconds', game.seconds,
      'score', game.score,
      'beginning', proverb.beginning,
      'options', game.options,
      'passed', extract(epoch from (clock_timestamp() - game.asked_at)),
      'choice', game.choice,
      'points', case when revealed then game.points end,
      'correct', case when revealed then game.correct end,
      'meaning', case when revealed then proverb.meaning end));
end
$$;

-- joining puts the name in the ranking with 0; joining again only changes the name
create function public.join_game(player_name text) returns json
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
  insert into public.best_players (user_id, name, score) values (auth.uid(), clean, 0)
  on conflict (user_id) do update set name = excluded.name;
  insert into public.solo_games (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return public.game_view();
end
$$;

create function public.start_game() returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.solo_games;
begin
  if not exists (select 1 from public.best_players where user_id = auth.uid()) then
    raise exception 'join the game first';
  end if;
  insert into public.solo_games (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select * into game from public.solo_games where user_id = auth.uid() for update;
  if game.phase in ('idle', 'over') then  -- pressing twice does nothing
    update public.solo_games set score = 0 where user_id = auth.uid();
    perform public.solo_ask(auth.uid(), 1);
  end if;
  return public.game_view();
end
$$;

create function public.answer_game(round_number integer, picked integer) returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.solo_games;
  time_left numeric;
  gained integer := 0;
begin
  select * into game from public.solo_games where user_id = auth.uid() for update;
  if game.phase = 'question' and game.round = round_number and picked between 1 and 4 then
    time_left := game.seconds - extract(epoch from (clock_timestamp() - game.asked_at));
    if time_left >= -1 then
      -- right answer: 500 points, plus up to 500 for speed
      if picked = game.correct then
        gained := 500 + round(500 * greatest(time_left, 0) / game.seconds);
      end if;
      update public.solo_games set phase = 'reveal', choice = picked, points = gained, score = score + gained
      where user_id = auth.uid();
      -- the ranking moves as soon as the player passes their own best
      update public.best_players set score = game.score + gained, played_at = clock_timestamp()
      where user_id = auth.uid() and score < game.score + gained;
    end if;
  end if;
  return public.game_view();
end
$$;

-- the phone calls this when its clock reaches zero; the database checks its own clock
create function public.time_up(round_number integer) returns json
language plpgsql security definer set search_path = ''
as $$
begin
  update public.solo_games set phase = 'reveal', choice = null, points = 0
  where user_id = auth.uid() and phase = 'question' and round = round_number
    and clock_timestamp() - asked_at >= make_interval(secs => seconds);
  return public.game_view();
end
$$;

create function public.next_question(round_number integer) returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.solo_games;
begin
  select * into game from public.solo_games where user_id = auth.uid() for update;
  if game.phase = 'reveal' and game.round = round_number then
    if game.round < game.rounds then
      perform public.solo_ask(auth.uid(), game.round + 1);
    else
      update public.solo_games set phase = 'over' where user_id = auth.uid();
    end if;
  end if;
  return public.game_view();
end
$$;

-- leaves the game; the points already won stay in the ranking
create function public.quit_game() returns json
language plpgsql security definer set search_path = ''
as $$
begin
  update public.solo_games set phase = 'idle', round = 0, score = 0 where user_id = auth.uid();
  return public.game_view();
end
$$;

-- a rude name leaves the ranking (their game goes with it)
create or replace function public.remove_player(player uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  delete from public.best_players where user_id = player;
end
$$;

revoke execute on function
  public.solo_ask(uuid, integer), public.game_view(), public.join_game(text), public.start_game(),
  public.answer_game(integer, integer), public.time_up(integer), public.next_question(integer), public.quit_game()
  from public, anon, authenticated;
grant execute on function
  public.game_view(), public.join_game(text), public.start_game(), public.answer_game(integer, integer),
  public.time_up(integer), public.next_question(integer), public.quit_game()
  to authenticated;
