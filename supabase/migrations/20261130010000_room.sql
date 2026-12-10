-- The live room: admins and moderation, room statistics, and the voice server registering itself.

-- who may approve corrections and hide wall messages
create table public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
revoke all on public.admins from anon, authenticated;
grant all on public.admins to service_role;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = ''
as $$ select exists (select 1 from public.admins where user_id = auth.uid()) $$;
revoke execute on function public.is_admin() from public, anon;
grant execute on function public.is_admin() to authenticated;

-- a hidden message never shows to others again, even if its owner shares it again
alter table public.messages add column hidden boolean not null default false;

drop policy "see own and shared messages" on public.messages;
create policy "see own and shared messages" on public.messages
  for select to authenticated using (user_id = auth.uid() or (shared and not hidden));

drop policy "vote on shared messages" on public.votes;
create policy "vote on shared messages" on public.votes
  for insert to authenticated
  with check (user_id = auth.uid()
              and exists (select 1 from public.messages m where m.id = message_id and m.shared and not m.hidden));

drop policy "see own and approved corrections" on public.corrections;
create policy "see own and approved corrections" on public.corrections
  for select to authenticated using (created_by = auth.uid() or approved or public.is_admin());

create function public.hide_message(message_id uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  update public.messages set hidden = true where id = message_id;
end
$$;

create function public.review_correction(correction_id bigint, accept boolean) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  if accept then
    update public.corrections set approved = true where id = correction_id;
  else
    delete from public.corrections where id = correction_id;
  end if;
end
$$;
revoke execute on function public.hide_message(uuid) from public, anon;
revoke execute on function public.review_correction(bigint, boolean) from public, anon;
grant execute on function public.hide_message(uuid) to authenticated;
grant execute on function public.review_correction(bigint, boolean) to authenticated;

-- numbers for the projector screen (counts only, no message content)
create function public.room_stats() returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'turns', (select count(*) from public.messages where reply <> ''),
    'people', (select count(distinct user_id) from public.messages where reply <> ''),
    'laughs', (select count(*) from public.votes),
    'learned', (select count(*) from public.corrections where approved),
    'voice_online', exists (select 1 from public.settings
                            where key = 'voice_seen' and value::timestamptz > now() - interval '3 minutes'))
$$;
revoke execute on function public.room_stats() from public, anon;
grant execute on function public.room_stats() to authenticated;

-- the Colab voice server reports its new link here, once a minute.
-- It needs the voice token (settings 'voice_token'), not the secret key.
create function public.register_voice(url text, token text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if token is null or not exists (select 1 from public.settings s
                                  where s.key = 'voice_token' and s.value = register_voice.token) then
    raise exception 'wrong voice token' using errcode = '42501';
  end if;
  if url is null or url !~ '^https://[a-z0-9-]+\.trycloudflare\.com$' then
    raise exception 'not a voice server link' using errcode = '22023';
  end if;
  insert into public.settings (key, value) values ('voice_url', url), ('voice_seen', now()::text)
  on conflict (key) do update set value = excluded.value;
end
$$;
revoke execute on function public.register_voice(text, text) from public;
grant execute on function public.register_voice(text, text) to anon, authenticated;
