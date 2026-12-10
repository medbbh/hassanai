-- A recording page: a reader we choose reads lines aloud. The recordings are private.

-- who may record
create table public.readers (
  user_id uuid primary key references auth.users (id) on delete cascade
);

-- what to read
create table public.reading_lines (
  id integer generated always as identity primary key,
  text text not null unique
);

-- one take per line and reader. An empty path means the line was skipped.
create table public.reading_takes (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  line_id integer not null references public.reading_lines (id) on delete cascade,
  text text not null,                 -- exactly what was on the screen while reading
  path text,
  seconds numeric not null default 0,
  created_at timestamptz not null default now(),
  primary key (user_id, line_id)
);

alter table public.readers enable row level security;
alter table public.reading_lines enable row level security;
alter table public.reading_takes enable row level security;
revoke all on public.readers, public.reading_lines, public.reading_takes from anon, authenticated;
grant all on public.readers, public.reading_lines, public.reading_takes to service_role;
grant select on public.reading_lines to authenticated;
grant select, insert, update on public.reading_takes to authenticated;

create function public.is_reader() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.readers where user_id = auth.uid()) $$;
revoke execute on function public.is_reader() from public, anon, authenticated;
grant execute on function public.is_reader() to authenticated;

create policy "readers see the lines" on public.reading_lines
  for select to authenticated using ((select public.is_reader()));
create policy "readers see their takes" on public.reading_takes
  for select to authenticated using (user_id = (select auth.uid()) and (select public.is_reader()));
create policy "readers add their takes" on public.reading_takes
  for insert to authenticated with check (user_id = (select auth.uid()) and (select public.is_reader()));
create policy "readers redo their takes" on public.reading_takes
  for update to authenticated using (user_id = (select auth.uid()) and (select public.is_reader()))
  with check (user_id = (select auth.uid()) and (select public.is_reader()));

-- the sound files: a private bucket, WAV only, each reader in a folder with their user id
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('recordings', 'recordings', false, 5242880, array['audio/wav'])
on conflict (id) do nothing;

create policy "readers save their recordings" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'recordings' and (select public.is_reader())
              and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "readers hear their recordings" on storage.objects
  for select to authenticated
  using (bucket_id = 'recordings' and (select public.is_reader())
         and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy "readers replace their recordings" on storage.objects
  for update to authenticated
  using (bucket_id = 'recordings' and (select public.is_reader())
         and (storage.foldername(name))[1] = (select auth.uid())::text);
