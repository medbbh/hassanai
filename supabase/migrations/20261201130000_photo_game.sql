-- The photo game: a photo appears and the player types its Hassaniya name. 3 tries, 30 seconds.

-- the photos and the names that count. Players never read this table: it holds the answers.
create table public.photos (
  id integer generated always as identity primary key,
  path text not null unique,            -- a random file name in the "photos" bucket, so it tells nothing
  names text[] not null check (cardinality(names) between 1 and 20 and array_position(names, '') is null),
  credit text not null default '',      -- who made the photo, and its license
  source text not null default '' check (source = '' or source ~ '^https?://'),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- wrong answers, so an admin can accept the ones that are right
create table public.photo_misses (
  photo_id integer not null references public.photos (id) on delete cascade,
  answer text not null,
  times integer not null default 1,
  primary key (photo_id, answer)
);

alter table public.photos enable row level security;
alter table public.photo_misses enable row level security;
revoke all on public.photos, public.photo_misses from anon, authenticated;
grant all on public.photos, public.photo_misses to service_role;
grant select, insert, update, delete on public.photos to authenticated;
grant select, delete on public.photo_misses to authenticated;
create policy "admins manage the photos" on public.photos
  for all to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy "admins see the wrong answers" on public.photo_misses
  for select to authenticated using ((select public.is_admin()));
create policy "admins remove wrong answers" on public.photo_misses
  for delete to authenticated using ((select public.is_admin()));

-- this game's own ranking: each player's best score in one game
create table public.photo_players (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  score integer not null default 0,
  played_at timestamptz not null default now()
);
alter table public.photo_players enable row level security;
revoke all on public.photo_players from anon, authenticated;
grant all on public.photo_players to service_role;
grant select on public.photo_players to authenticated;
create policy "everyone signed in sees the photo ranking" on public.photo_players
  for select to authenticated using (true);
alter publication supabase_realtime add table public.photo_players;

-- one row per player: their own game. Only the functions below touch it.
create table public.photo_games (
  user_id uuid primary key references public.photo_players (user_id) on delete cascade,
  phase text not null default 'idle' check (phase in ('idle', 'question', 'reveal', 'over')),
  round integer not null default 0,
  rounds integer not null default 7,
  seconds integer not null default 30,
  score integer not null default 0,
  photo_id integer references public.photos (id) on delete set null,
  wrong text[] not null default '{}',   -- this photo's wrong answers
  solved boolean not null default false,
  points integer not null default 0,
  asked_at timestamptz,
  in_game integer[] not null default '{}',  -- photos of this game
  asked integer[] not null default '{}'     -- photos this player already got
);
alter table public.photo_games enable row level security;
revoke all on public.photo_games from anon, authenticated;
grant all on public.photo_games to service_role;

-- two spellings of the same word become the same text: no vowel marks or ء, أ إ آ as ا, ؤ as و,
-- ئ and ى as ي, ة as ه (and as ا at the end of a word), گ ق ك as one letter, ض as ظ,
-- no "ال" in front of a word, and a doubled letter as one
create function public.photo_normalize(input text) returns text
language sql immutable set search_path = ''
as $$
  select btrim(regexp_replace(regexp_replace(regexp_replace(regexp_replace(
    translate(coalesce(input, ''),
      'أإآٱؤئىیةھہگقڨݣڭکض' || 'ء' || U&'\064B\064C\064D\064E\064F\0650\0651\0652\0670\0640\200C\200D\200E\200F'
        || '.,،!?؟؛:;"()«»_-',
      'ااااويييهههككككككظ'),
    '(^|\s)ال(?=\S\S)', '\1', 'g'),
    '(.)\1+', '\1', 'g'),
    '(?<=\S\S)ه(?=\s|$)', 'ا', 'g'),
    '\s+', ' ', 'g'))
$$;

-- is a typed answer close enough to a name? Spaces never count, a first "ل" may be there or not,
-- and a long enough name forgives a wrong, missing or extra letter
create extension if not exists fuzzystrmatch with schema extensions;

create function public.photo_matches(answer text, name text) returns boolean
language plpgsql immutable set search_path = ''
as $$
declare
  typed text := public.photo_normalize(answer);
  wanted text := public.photo_normalize(name);
  said text := replace(typed, ' ', '');
  target text := replace(wanted, ' ', '');
  mine text;
  theirs text;
  slips integer;
begin
  if said = '' or target = '' then
    return false;
  end if;
  -- two words where one is exactly the name, as in "كاس أتاي" for "كاس"
  if cardinality(string_to_array(typed, ' ')) = 2 and wanted = any (string_to_array(typed, ' ')) then
    return true;
  end if;
  foreach mine in array array[said, regexp_replace(said, '^ل(?=...)', '')] loop
    foreach theirs in array array[target, regexp_replace(target, '^ل(?=...)', '')] loop
      slips := 0;
      if char_length(theirs) >= 7 then
        slips := 2;
      elsif char_length(theirs) >= 4 then
        slips := 1;
      elsif char_length(theirs) = 3 and char_length(mine) = 4 then
        slips := 1;  -- a short name only forgives an extra letter
      end if;
      if extensions.levenshtein(mine, theirs) <= slips then
        return true;
      end if;
    end loop;
  end loop;
  return false;
end
$$;

-- puts a player's next photo in their game
create function public.photo_ask(player uuid, round_number integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  game public.photo_games;
  picked integer;
begin
  select * into game from public.photo_games where user_id = player;
  -- a photo comes back only after this player got all of them
  if not exists (select 1 from public.photos p where p.active and p.id <> all (game.asked)) then
    game.asked := '{}';
  end if;
  -- a thing already shown in this game (a second photo of it) comes last
  select p.id into picked from public.photos p
  where p.active and p.id <> all (game.asked) and p.id <> all (game.in_game)
  order by exists (select 1 from public.photos s where s.id = any (game.in_game) and s.names[1] = p.names[1]),
           random()
  limit 1;
  if picked is null then
    update public.photo_games set phase = 'over' where user_id = player;
    return;
  end if;
  update public.photo_games
  set phase = 'question', round = round_number, photo_id = picked, wrong = '{}', solved = false, points = 0,
      asked_at = clock_timestamp(), asked = game.asked || picked, in_game = game.in_game || picked
  where user_id = player;
end
$$;

-- what the signed in player may see now; every game function below answers with it
create function public.photo_view() returns json
language plpgsql security definer set search_path = ''
as $$
declare
  me public.photo_players;
  game public.photo_games;
  photo public.photos;
  revealed boolean;
begin
  if auth.uid() is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  select * into me from public.photo_players where user_id = auth.uid();
  if not found then
    -- the name used in the proverb game, to fill in the form
    return json_build_object('me', null, 'game', null,
      'name', (select b.name from public.best_players b where b.user_id = auth.uid()));
  end if;
  select * into game from public.photo_games where user_id = auth.uid();
  select * into photo from public.photos where id = game.photo_id;
  revealed := coalesce(game.phase in ('reveal', 'over'), false);
  return json_build_object(
    'me', json_build_object('user_id', me.user_id, 'name', me.name, 'score', me.score),
    'game', json_build_object(
      'phase', coalesce(game.phase, 'idle'),
      'round', game.round,
      'rounds', game.rounds,
      'seconds', game.seconds,
      'score', game.score,
      'path', photo.path,
      'wrong', coalesce(game.wrong, '{}'),
      'passed', extract(epoch from (clock_timestamp() - game.asked_at)),
      'solved', case when revealed then game.solved end,
      'points', case when revealed then game.points end,
      'answer', case when revealed then photo.names[1] end,
      'credit', case when revealed then photo.credit end,
      'source', case when revealed then photo.source end));
end
$$;

create function public.photo_join(player_name text) returns json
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
  insert into public.photo_players (user_id, name) values (auth.uid(), clean)
  on conflict (user_id) do update set name = excluded.name;
  insert into public.photo_games (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  return public.photo_view();
end
$$;

create function public.photo_start() returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.photo_games;
  available integer;
begin
  if not exists (select 1 from public.photo_players where user_id = auth.uid()) then
    raise exception 'join the game first';
  end if;
  select count(*) into available from public.photos where active;
  if available = 0 then
    raise exception 'no photos yet';
  end if;
  insert into public.photo_games (user_id) values (auth.uid()) on conflict (user_id) do nothing;
  select * into game from public.photo_games where user_id = auth.uid() for update;
  if game.phase in ('idle', 'over') then  -- pressing twice does nothing
    update public.photo_games set score = 0, rounds = least(7, available), in_game = '{}'
    where user_id = auth.uid();
    perform public.photo_ask(auth.uid(), 1);
  end if;
  return public.photo_view();
end
$$;

create function public.photo_answer(round_number integer, answer text) returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.photo_games;
  photo public.photos;
  clean text := btrim(regexp_replace(coalesce(answer, ''), '\s+', ' ', 'g'));
  typed text;
  time_left numeric;
  gained integer;
begin
  typed := public.photo_normalize(clean);
  select * into game from public.photo_games where user_id = auth.uid() for update;
  if game.phase = 'question' and game.round = round_number and typed <> '' and char_length(clean) <= 40 then
    time_left := game.seconds - extract(epoch from (clock_timestamp() - game.asked_at));
    select * into photo from public.photos where id = game.photo_id;
    if photo.id is not null and time_left >= -1 then
      if exists (select 1 from unnest(photo.names) as n (name) where public.photo_matches(clean, n.name)) then
        -- 900, 600 or 300 for the first, second or third try, plus up to 200 for speed
        gained := 900 - 300 * cardinality(game.wrong) + round(200 * greatest(time_left, 0) / game.seconds);
        update public.photo_games set phase = 'reveal', solved = true, points = gained, score = score + gained
        where user_id = auth.uid();
        -- the ranking moves as soon as the player passes their own best
        update public.photo_players set score = game.score + gained, played_at = clock_timestamp()
        where user_id = auth.uid() and score < game.score + gained;
      elsif not exists (select 1 from unnest(game.wrong) as w (word) where public.photo_normalize(w.word) = typed) then
        -- the same wrong word twice does not use a try
        update public.photo_games
        set wrong = wrong || clean, phase = case when cardinality(wrong) >= 2 then 'reveal' else phase end
        where user_id = auth.uid();
        -- at most 50 different wrong words are kept for one photo
        insert into public.photo_misses as m (photo_id, answer)
        select photo.id, clean
        where (select count(*) from public.photo_misses x where x.photo_id = photo.id) < 50
           or exists (select 1 from public.photo_misses x where x.photo_id = photo.id and x.answer = clean)
        on conflict on constraint photo_misses_pkey do update set times = m.times + 1;
      end if;
    end if;
  end if;
  return public.photo_view();
end
$$;

-- the phone calls this when its clock reaches zero; the database checks its own clock
create function public.photo_time_up(round_number integer) returns json
language plpgsql security definer set search_path = ''
as $$
begin
  update public.photo_games set phase = 'reveal', solved = false, points = 0
  where user_id = auth.uid() and phase = 'question' and round = round_number
    and clock_timestamp() - asked_at >= make_interval(secs => seconds);
  return public.photo_view();
end
$$;

create function public.photo_next(round_number integer) returns json
language plpgsql security definer set search_path = ''
as $$
declare
  game public.photo_games;
begin
  select * into game from public.photo_games where user_id = auth.uid() for update;
  if game.phase = 'reveal' and game.round = round_number then
    if game.round < game.rounds then
      perform public.photo_ask(auth.uid(), game.round + 1);
    else
      update public.photo_games set phase = 'over' where user_id = auth.uid();
    end if;
  end if;
  return public.photo_view();
end
$$;

-- leaves the game; the points already won stay in the ranking
create function public.photo_quit() returns json
language plpgsql security definer set search_path = ''
as $$
begin
  update public.photo_games set phase = 'idle', round = 0, score = 0 where user_id = auth.uid();
  return public.photo_view();
end
$$;

-- an admin says a wrong answer is right: it becomes one of the photo's names
create function public.photo_accept(photo integer, word text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.photos p set names = p.names || btrim(word)
  where p.id = photo and btrim(word) <> ''
    and not exists (select 1 from unnest(p.names) as n (name)
                    where public.photo_normalize(n.name) = public.photo_normalize(word));
  delete from public.photo_misses m
  where m.photo_id = photo and public.photo_normalize(m.answer) = public.photo_normalize(word);
end
$$;

-- a rude name leaves both rankings (their games go with it)
create or replace function public.remove_player(player uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  delete from public.best_players where user_id = player;
  delete from public.photo_players where user_id = player;
end
$$;

revoke execute on function
  public.photo_normalize(text), public.photo_matches(text, text), public.photo_ask(uuid, integer), public.photo_view(), public.photo_join(text),
  public.photo_start(), public.photo_answer(integer, text), public.photo_time_up(integer),
  public.photo_next(integer), public.photo_quit(), public.photo_accept(integer, text)
  from public, anon, authenticated;
grant execute on function
  public.photo_view(), public.photo_join(text), public.photo_start(), public.photo_answer(integer, text),
  public.photo_time_up(integer), public.photo_next(integer), public.photo_quit(), public.photo_accept(integer, text)
  to authenticated;

-- the photo files: anyone with the address can see one, only admins add or remove them
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 524288, array['image/jpeg'])
on conflict (id) do nothing;

create policy "admins add photo files" on storage.objects
  for insert to authenticated with check (bucket_id = 'photos' and (select public.is_admin()));
create policy "admins see photo files" on storage.objects
  for select to authenticated using (bucket_id = 'photos' and (select public.is_admin()));
create policy "admins remove photo files" on storage.objects
  for delete to authenticated using (bucket_id = 'photos' and (select public.is_admin()));
