-- The wall of best players: the best score of each player in one finished game.

create table public.best_players (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null,
  score integer not null,
  played_at timestamptz not null default now()
);

alter table public.best_players enable row level security;
revoke all on public.best_players from anon, authenticated;
grant all on public.best_players to service_role;
grant select on public.best_players to authenticated;
create policy "everyone signed in sees the best players" on public.best_players
  for select to authenticated using (true);

-- runs when a game reaches its end; a game that was left in the middle does not count
create function public.save_best_players() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.best_players as best (user_id, name, score)
  select p.user_id, p.name, p.score from public.players p where p.score > 0
  on conflict (user_id) do update
  set name = excluded.name,
      score = greatest(best.score, excluded.score),
      played_at = case when excluded.score > best.score then now() else best.played_at end;
  return null;
end
$$;
revoke execute on function public.save_best_players() from public, anon, authenticated;

create trigger game_ended after update of phase on public.game_state
for each row when (new.phase = 'end' and old.phase <> 'end')
execute function public.save_best_players();

-- a rude name leaves the game and the wall
create or replace function public.remove_player(player uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  delete from public.players where user_id = player;
  delete from public.best_players where user_id = player;
end
$$;
