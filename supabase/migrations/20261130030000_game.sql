-- The proverb game: the screen shows the start of a proverb, phones pick the ending.
-- The right answer stays on the server until the host reveals it.

create table public.game_proverbs (
  id integer generated always as identity primary key,
  beginning text not null unique,
  ending text not null,
  meaning text not null,
  used boolean not null default false
);

-- what everyone may see (one row)
create table public.game_state (
  id integer primary key default 1 check (id = 1),
  phase text not null default 'lobby' check (phase in ('lobby', 'question', 'reveal', 'end')),
  round integer not null default 0,
  rounds integer not null default 7,
  seconds integer not null default 20,
  started_at timestamptz,
  beginning text,
  options text[],
  answered integer not null default 0,
  correct integer,        -- filled only at the reveal
  meaning text
);
insert into public.game_state (id) values (1);

-- the right answer of the running question (one row)
create table public.game_secret (
  id integer primary key default 1 check (id = 1),
  correct integer,
  meaning text
);
insert into public.game_secret (id) values (1);

create table public.players (
  user_id uuid primary key references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 20),
  score integer not null default 0,
  joined_at timestamptz not null default now()
);

create table public.game_answers (
  user_id uuid not null references public.players (user_id) on delete cascade,
  round integer not null,
  choice integer not null check (choice between 1 and 4),
  points integer not null,
  primary key (user_id, round)
);

alter table public.game_proverbs enable row level security;
alter table public.game_state enable row level security;
alter table public.game_secret enable row level security;
alter table public.players enable row level security;
alter table public.game_answers enable row level security;

-- clients only read the state and the scores; every change goes through the functions below
revoke all on public.game_proverbs, public.game_state, public.game_secret, public.players, public.game_answers
  from anon, authenticated;
grant all on public.game_proverbs, public.game_state, public.game_secret, public.players, public.game_answers
  to service_role;
grant select on public.game_state, public.players to authenticated;
create policy "everyone signed in sees the game" on public.game_state for select to authenticated using (true);
create policy "everyone signed in sees the scores" on public.players for select to authenticated using (true);

create function public.server_time() returns timestamptz
language sql volatile set search_path = ''
as $$ select clock_timestamp() $$;

create function public.join_game(player_name text) returns void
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
  on conflict (user_id) do update set name = excluded.name;
end
$$;

create function public.answer_game(round_number integer, picked integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  state public.game_state;
  time_left numeric;
  gained integer := 0;
begin
  select * into state from public.game_state where id = 1 for update;
  if state.phase <> 'question' or state.round <> round_number then
    raise exception 'this question is closed';
  end if;
  time_left := state.seconds - extract(epoch from (clock_timestamp() - state.started_at));
  if time_left < -1 then
    raise exception 'this question is closed';
  end if;
  if not exists (select 1 from public.players where user_id = auth.uid()) then
    raise exception 'join the game first';
  end if;
  -- right answer: 500 points, plus up to 500 for speed
  if picked = (select correct from public.game_secret where id = 1) then
    gained := 500 + round(500 * greatest(time_left, 0) / state.seconds);
  end if;
  insert into public.game_answers (user_id, round, choice, points) values (auth.uid(), round_number, picked, gained);
  update public.game_state set answered = answered + 1 where id = 1;
end
$$;

-- my own answer; the points stay secret while the question is open
create function public.my_answer(round_number integer) returns json
language sql stable security definer set search_path = ''
as $$
  select json_build_object(
    'choice', a.choice,
    'points', case when s.phase = 'question' and s.round = a.round then null else a.points end)
  from public.game_answers a, public.game_state s
  where a.user_id = auth.uid() and a.round = round_number and s.id = 1
$$;

-- puts a new question on the screen (only used by host_next)
create function public.game_ask(round_number integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  picked public.game_proverbs;
  choices text[];
begin
  if not exists (select 1 from public.game_proverbs where not used) then
    update public.game_proverbs set used = false where used;
  end if;
  select * into picked from public.game_proverbs where not used order by random() limit 1;
  update public.game_proverbs set used = true where id = picked.id;
  -- the right ending and three endings of other proverbs, shuffled
  select array_agg(x.ending order by random()) into choices
  from (
    (select picked.ending as ending)
    union all
    (select other.ending
     from (select distinct p.ending from public.game_proverbs p where p.ending <> picked.ending) other
     order by random() limit 3)
  ) x;
  update public.game_secret set correct = array_position(choices, picked.ending), meaning = picked.meaning where id = 1;
  update public.game_state
  set phase = 'question', round = round_number, started_at = clock_timestamp(), beginning = picked.beginning,
      options = choices, answered = 0, correct = null, meaning = null
  where id = 1;
end
$$;

-- the host's one button: lobby -> question -> reveal -> ... -> end -> lobby.
-- It does nothing if the game already moved on, so pressing twice is safe.
create function public.host_next(from_phase text, from_round integer) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  state public.game_state;
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  select * into state from public.game_state where id = 1 for update;
  if state.phase <> from_phase or state.round <> from_round then
    return;
  end if;
  if state.phase = 'lobby' then
    delete from public.game_answers where round >= 0;
    update public.players set score = 0 where score <> 0;
    perform public.game_ask(1);
  elsif state.phase = 'question' then
    update public.players p set score = p.score + a.points
    from public.game_answers a
    where a.user_id = p.user_id and a.round = state.round;
    update public.game_state g set phase = 'reveal', correct = s.correct, meaning = s.meaning
    from public.game_secret s
    where g.id = 1 and s.id = 1;
  elsif state.phase = 'reveal' and state.round < state.rounds then
    perform public.game_ask(state.round + 1);
  elsif state.phase = 'reveal' then
    update public.game_state set phase = 'end' where id = 1;
  else
    delete from public.game_answers where round >= 0;
    update public.players set score = 0 where score <> 0;
    update public.game_state
    set phase = 'lobby', round = 0, started_at = null, beginning = null, options = null,
        answered = 0, correct = null, meaning = null
    where id = 1;
  end if;
end
$$;

-- for a rude name
create function public.remove_player(player uuid) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'admins only' using errcode = '42501';
  end if;
  delete from public.players where user_id = player;
end
$$;

revoke execute on function public.server_time(), public.join_game(text), public.answer_game(integer, integer),
  public.my_answer(integer), public.game_ask(integer), public.host_next(text, integer), public.remove_player(uuid)
  from public, anon, authenticated;
grant execute on function public.server_time(), public.join_game(text), public.answer_game(integer, integer),
  public.my_answer(integer), public.host_next(text, integer), public.remove_player(uuid)
  to authenticated;

alter publication supabase_realtime add table public.game_state, public.players;

-- the questions: proverbs that split well into a beginning and an ending
insert into public.game_proverbs (beginning, ending, meaning) values
  ('أحْمَ من كُليب', 'اللي يحم الخلوات', 'يضرب للذي يحمي ما لا يحمى كالخلاء'),
  ('إدير خمسة', 'اللي ما كلع عشرة', 'للتحذير من التخمة'),
  ('إدَوَرْ معاك', 'اللي ما يبغيك تجبر', 'يضرب في من يظهر الود وهو كاذب'),
  ('إزينهالك', 'اللي ما ينفعك فيها', 'يدفع بالذي يدفع بآخر على أمر خطر ثم لا يهمه الأمر بعد ذلك'),
  ('إشوف أزراك', 'اللي ما ظاكُ', 'أي يرى بريق الأشياء ولا يذوقها'),
  ('إشوف ألباسك', 'اللي ما يعرف أباش متعشي', 'في أهمية حسن المظهر'),
  ('أعطين ما تخل', 'اللي يبغين', 'للتحذير من سؤال الناس'),
  ('إلى أتافك لحمار ولحوار', 'ايعلم اشهيك وانهيك', 'في تأثير الصحبة وعدوى الأخلاق'),
  ('إلى اكذبن مع الناس', 'ما نكذب وحدن', 'في الحث على المصارحة والصدق سيما بين القرباء'),
  ('تنقلايت فم العين', 'ما تموت', 'يضرب لأهمية الجار الحسن'),
  ('اجماعت الحق', 'ما تتحاكر', 'يضرب للحث على قول الحق، وأن عاقبة السير مع الحق محمودة'),
  ('جهار البير', 'يراع فالظاية', 'يضرب فيمن يصرف طاقته فيما هو غني عنه'),
  ('لحطب لغليظ يثقب', 'ألا بالركيك', 'في أهمية الجماعة، وأنه لا غنى للقوي عن الضعيف'),
  ('الخاطر ما يطمع فيه', 'ماه لكراد', 'في الحث على إكرام الضيف'),
  ('خظ الماء', 'ايجيك الطين', 'لترك الأمور تجري على طبيعتها، تفادياً لجلب الأسوأ'),
  ('دير راصك بين الروص', 'وادع بالسلامة', 'في السير مع المجتمع ومجاملته'),
  ('دير الخير فبلد', 'أمنين أيكر', 'لوضع الخير فيمن يشكره'),
  ('رغوتين ما يخلط', 'رغوة الدم ورغوة اللبن', 'يضرب لصعوبة الجمع بين البناء والهدم'),
  ('ساوي أجمالك', 'ما تعرف أعل أيهم تعكب', 'في المساواة في كل الأمور'),
  ('السعد إدر عل كل راص', 'يغير ماه كل راص يحلبه', 'في الحظ يمكن أن يحظى به الجميع ولكن قليل من يستغله'),
  ('أسكات أفوقت', 'أجواب أندامة', 'في الصمت أفضل من جواب يندم عليه'),
  ('شين النية', 'إخل الرجال بلا خوت', 'للحث على حب الخير للناس وخطر الحسد'),
  ('صابونت العز', 'أطياح فلخلاك', 'لأن تغير خواطر الناس يزيل المحبة من القلوب'),
  ('طول أسر', 'تحمد أصباح', 'للجد في العمل واستغلال الفرص'),
  ('الطير ما يطير', 'بريشات بوه', 'للتحذير من الاعتماد على مجد الآباء'),
  ('الضيف يتخط', 'الخيم الي اتعشيه', 'في الاغترار بالمظهر'),
  ('قالت الحجرة ابتلين', 'قالت الطوبة ما قلن شي', 'في الفرق بين الضعيف والقوي وأن الأخير إذا تضرر فأحرى الضعيف'),
  ('كذبة وحدة تمل مزود', 'والثانية ما دير فيه حب', 'في التحذير من مغبة الكذب'),
  ('كل ظحكة', 'سابكه تخميمة', 'فالعاقل لا ينبغي أن يضحك إلا بعد تفكير'),
  ('المرسول ابرد الرص', 'يغير ما يبرد لخلاك', 'في الحث على مباشرة الأمور بالنفس'),
  ('لولا العجلة', 'ما يغص حد', 'في التحذير من الشره'),
  ('أللي بغاك وحلك', 'واللي كرهك روحك', 'في الحث على المكافأة على المحبة'),
  ('اللي سبكك بلْويلَ', 'سبكك بحْوَيْلَ', 'في أهمية التقدم في العمر والتجربة'),
  ('أللي شار الدون بلهون', 'شك أن غابن وهو مغبون', 'للتحذير من شراء المعيب ولو رخص ثمنه'),
  ('اللي عظ أحنش', 'يخلع لحبل', 'في الحذر الشديد بعد التجربة المؤلمة'),
  ('أل ما يحمَدْ القليل', 'ما يحمد الكثير', 'في شكر الناس على صنيعهم'),
  ('أل ما شاف السما', 'لا تنعتها له', 'في التحذير من بذل النصيحة لمن لا يسمع النصح'),
  ('أل ما يحلب بَيْد', 'ما يبياظ أخديدُ', 'في أهمية مباشرة المرء أعماله بنفسه'),
  ('أل ملح ما ملح', 'جار كيف أللي ما ملح', 'في أن من حصل على شيء ولم يستفد جاره منه فكأنما لم يحصل على شيء'),
  ('ما يموت لعجل', 'ولا تيبس أتاديت', 'في الوسطية في الأمور'),
  ('نبغيلك بغيك', 'ولا نكره لك كرهك', 'في الدبلوماسية وعدم التدخل في شؤون الآخرين'),
  ('وكلت ألهات', 'ما يكلعهَ ماه اللسان', 'يضرب في ضرورة مباشرة الإنسان أعماله بنفسه'),
  ('يعمل إرد أخبارنا', 'اللي يبغينا', 'في أهمية ناقل الخبر فباستطاعته تحسينه أو تقبيحه'),
  ('يكتب بالعودان', 'ويغسل بالوديان', 'للذي يبني ويهدم في وقت واحد'),
  ('يمرك الراص', 'اللي ما أمرك الكراص', 'في أهمية التوثيق في الاتفاقيات والعقود');
