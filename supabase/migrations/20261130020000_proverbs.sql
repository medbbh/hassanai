-- Hassaniya proverbs Hassan can quote (only the server reads them).
create table public.proverbs (
  proverb text primary key,
  meaning text not null
);
alter table public.proverbs enable row level security;
revoke all on public.proverbs from anon, authenticated;
grant all on public.proverbs to service_role;

-- If the message asks for a proverb: some proverbs. If it quotes one: that one. Otherwise nothing.
create function public.proverbs_for(query text, how_many integer default 8)
returns table (proverb text, meaning text)
language sql volatile set search_path = public, extensions
as $$
  select p.proverb, p.meaning
  from public.proverbs p
  where word_similarity(public.normalize_hs(p.proverb), public.normalize_hs(query)) > 0.6
     or public.normalize_hs(query) ~ '(^| )(ال)?(مثل|امثال|امثلة)($|[ ؟?،.!])'
  order by word_similarity(public.normalize_hs(p.proverb), public.normalize_hs(query)) > 0.6 desc, random()
  limit how_many
$$;
revoke execute on function public.proverbs_for(text, integer) from public, anon, authenticated;
grant execute on function public.proverbs_for(text, integer) to service_role;
