-- A reader can correct the words of a line. The uploaded text stays; the correction sits beside it.

alter table public.reading_lines add column fixed text
  check (fixed = btrim(fixed) and length(fixed) between 1 and 200 and fixed !~ '[|\n\r]');

-- only this column can be changed from the web
grant update (fixed) on public.reading_lines to authenticated;
create policy "readers fix the lines" on public.reading_lines
  for update to authenticated using ((select public.is_reader())) with check ((select public.is_reader()));
