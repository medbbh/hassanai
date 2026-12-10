-- Question and answer pairs for Hassan's brain. Gemini drafts them, the readers correct them.
-- Only pairs marked "approved" are ever used for teaching or as examples.

create table public.chat_pairs (
  id integer generated always as identity primary key,
  question text not null unique check (question = btrim(question) and length(question) between 1 and 200),
  answer text not null check (answer = btrim(answer) and length(answer) between 1 and 200),
  draft_question text not null,        -- what the draft said first, never changed (to see how much was fixed)
  draft_answer text not null,
  status text not null default 'draft' check (status in ('draft', 'approved', 'rejected')),
  topic text,
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

alter table public.chat_pairs enable row level security;
revoke all on public.chat_pairs from anon, authenticated;
grant all on public.chat_pairs to service_role;
grant select on public.chat_pairs to authenticated;
-- only these columns can be changed from the web
grant update (question, answer, status, reviewed_by, reviewed_at) on public.chat_pairs to authenticated;

create policy "readers see the pairs" on public.chat_pairs
  for select to authenticated using ((select public.is_reader()));
create policy "readers correct the pairs" on public.chat_pairs
  for update to authenticated using ((select public.is_reader()))
  with check ((select public.is_reader()) and (reviewed_by is null or reviewed_by = (select auth.uid())));
