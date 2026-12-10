-- Hassan: tables, security rules, search, audio bucket and live updates.

create extension if not exists pg_trgm with schema extensions;

-- spelling differences ignored when searching
create function public.normalize_hs(input text) returns text
language sql immutable
as $$ select translate(input, 'أإآةىگڨ', 'اااهيكك') $$;

-- real Hassaniya sentences the brain copies (only the server reads them)
create table public.examples (
  id bigint generated always as identity primary key,
  hassaniya text not null unique,
  source text not null
);

-- vocabulary and set phrases with their meanings (only the server reads them)
create table public.words (
  hassaniya text primary key,
  meaning text not null
);

-- fixes from native speakers; only approved ones reach the brain
create table public.corrections (
  id bigint generated always as identity primary key,
  wrong text not null check (char_length(wrong) between 1 and 200),
  right_text text not null check (char_length(right_text) between 1 and 200),
  approved boolean not null default false,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  unique (wrong, right_text)
);

-- one row per turn of conversation
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  heard text not null default '',
  reply text not null default '',
  audio_path text,
  voice text,
  timings jsonb,
  shared boolean not null default false,
  votes integer not null default 0,
  created_at timestamptz not null default now()
);
create index messages_user_time on public.messages (user_id, created_at desc);
create index messages_time on public.messages (created_at desc);
create index messages_wall on public.messages (votes desc, created_at desc) where shared;

create table public.votes (
  message_id uuid not null references public.messages (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

-- server settings, for example the current Colab voice link
create table public.settings (
  key text primary key,
  value text not null
);

-- security: nothing is readable or writable unless a rule below allows it
alter table public.examples enable row level security;
alter table public.words enable row level security;
alter table public.corrections enable row level security;
alter table public.messages enable row level security;
alter table public.votes enable row level security;
alter table public.settings enable row level security;

revoke all on public.examples, public.words, public.corrections, public.messages, public.votes, public.settings from anon, authenticated;
grant all on public.examples, public.words, public.corrections, public.messages, public.votes, public.settings to service_role;
grant select on public.messages to authenticated;
grant select on public.votes to authenticated;
grant insert (message_id) on public.votes to authenticated;
grant select on public.corrections to authenticated;
grant insert (wrong, right_text) on public.corrections to authenticated;

create policy "see own and shared messages" on public.messages
  for select to authenticated using (user_id = auth.uid() or shared);

create policy "see own votes" on public.votes
  for select to authenticated using (user_id = auth.uid());
create policy "vote on shared messages" on public.votes
  for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.messages m where m.id = message_id and m.shared));

create policy "see own and approved corrections" on public.corrections
  for select to authenticated using (created_by = auth.uid() or approved);
create policy "suggest a correction" on public.corrections
  for insert to authenticated with check (created_by = auth.uid() and not approved);

-- a user puts their own message on the wall (they cannot edit anything else)
create function public.share_message(message_id uuid) returns void
language sql security definer set search_path = ''
as $$
  update public.messages set shared = true
  where id = message_id and user_id = auth.uid() and reply <> ''
$$;
revoke execute on function public.share_message(uuid) from public, anon;
grant execute on function public.share_message(uuid) to authenticated;

create function public.count_vote() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  update public.messages set votes = votes + 1 where id = new.message_id;
  return new;
end
$$;
create trigger count_vote after insert on public.votes
  for each row execute function public.count_vote();

-- sentences closest to what the person just said
create function public.closest_examples(query text, how_many integer default 30)
returns table (hassaniya text)
language sql stable set search_path = public, extensions
as $$
  select e.hassaniya
  from public.examples e
  where similarity(public.normalize_hs(e.hassaniya), public.normalize_hs(query)) > 0.08
  order by similarity(public.normalize_hs(e.hassaniya), public.normalize_hs(query)) desc
  limit how_many
$$;

-- the same everyday sentences on every turn, for general style
create function public.everyday_examples(how_many integer default 40)
returns table (hassaniya text)
language sql stable set search_path = public
as $$
  select e.hassaniya
  from public.examples e
  where e.source = 'dah'
    and array_length(string_to_array(e.hassaniya, ' '), 1) between 3 and 8
  order by md5(e.hassaniya)
  limit how_many
$$;

revoke execute on function public.closest_examples(text, integer) from public, anon, authenticated;
revoke execute on function public.everyday_examples(integer) from public, anon, authenticated;
grant execute on function public.closest_examples(text, integer) to service_role;
grant execute on function public.everyday_examples(integer) to service_role;

-- Hassan's spoken replies
insert into storage.buckets (id, name, public) values ('audio', 'audio', true)
on conflict (id) do nothing;

-- live wall
alter publication supabase_realtime add table public.messages;
