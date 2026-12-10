-- Vowel marks on a few letters, to make reading easier (approved 2026-11-30).

-- search ignores the marks, so a quoted proverb is still found
create or replace function public.normalize_hs(input text) returns text
language sql immutable set search_path = ''
as $$ select translate(input, 'أإآةىگڨ' || U&'\064B\064C\064D\064E\064F\0650\0651\0652', 'اااهيكك') $$;

-- the game
update public.game_proverbs set beginning = 'احمى من كُليب', ending = 'الي يحمي الخلوات'
where beginning = 'احمى من كليب' and ending = 'الي يحمي الخلوات';
update public.game_proverbs set beginning = 'ايزيّنهالك', ending = 'الي ما ينفعك فيها'
where beginning = 'ايزينهالك' and ending = 'الي ما ينفعك فيها';
update public.game_proverbs set beginning = 'ايشوف لباسك', ending = 'الي ما يعرف اباش متعشّي'
where beginning = 'ايشوف لباسك' and ending = 'الي ما يعرف اباش متعشي';
update public.game_proverbs set beginning = 'أربط لحمار مع لحوار', ending = 'يعلّمو الشهيگ ولى النهيگ'
where beginning = 'أربط لحمار مع لحوار' and ending = 'يعلمو الشهيگ ولى النهيگ';
update public.game_proverbs set beginning = 'خظّ الماء', ending = 'ايجيك الطين'
where beginning = 'خظ الماء' and ending = 'ايجيك الطين';
update public.game_proverbs set beginning = 'السعد ايدرّ اعل كل راص', ending = 'يغير ماه كل راص يحلبو'
where beginning = 'السعد ايدر اعل كل راص' and ending = 'يغير ماه كل راص يحلبو';
update public.game_proverbs set beginning = 'شين النية', ending = 'ايخلّي الرجال بلا خوت'
where beginning = 'شين النية' and ending = 'ايخلي الرجال بلا خوت';
update public.game_proverbs set beginning = 'الضيف يتخطّى', ending = 'الخيمة الي اتعشّيه'
where beginning = 'الضيف يتخطى' and ending = 'الخيمة الي اتعشيه';
update public.game_proverbs set beginning = 'گالت الحجرة ابتلينا', ending = 'گالت الطوبة ما گُلنا شي'
where beginning = 'گالت الحجرة ابتلينا' and ending = 'گالت الطوبة ما گلنا شي';
update public.game_proverbs set beginning = 'كذبة وحدة تملّ مِزود', ending = 'والثانية ما دير فيه حب'
where beginning = 'كذبة وحدة تمل مزود' and ending = 'والثانية ما دير فيه حب';
update public.game_proverbs set beginning = 'المرسول يبرّد الراص', ending = 'يغير ما يبرّد لخلاگ'
where beginning = 'المرسول يبرد الراص' and ending = 'يغير ما يبرد لخلاگ';
update public.game_proverbs set beginning = 'لولا العجلة', ending = 'ما يغصّ حد'
where beginning = 'لولا العجلة' and ending = 'ما يغص حد';
update public.game_proverbs set beginning = 'الي بغاك وحّلك', ending = 'والي كرهك روّحك'
where beginning = 'الي بغاك وحلك' and ending = 'والي كرهك روحك';
update public.game_proverbs set beginning = 'الي شار الدُّون بالهُون', ending = 'شك انو غابن وهو مغبون'
where beginning = 'الي شار الدون بالهون' and ending = 'شك انو غابن وهو مغبون';
update public.game_proverbs set beginning = 'الي عظّو لحنش', ending = 'يخلع لحبل'
where beginning = 'الي عظو لحنش' and ending = 'يخلع لحبل';
update public.game_proverbs set beginning = 'الشوكه من سگرتها', ending = 'امحدّه'
where beginning = 'الشوكه من سگرتها' and ending = 'امحده';
update public.game_proverbs set beginning = 'حِمل اجماعه', ending = 'ريش'
where beginning = 'حمل اجماعه' and ending = 'ريش';
update public.game_proverbs set beginning = 'اتعظّ ولل ماتعظّ', ending = 'لادير صبعك'
where beginning = 'اتعظ ولل ماتعظ' and ending = 'لادير صبعك';
update public.game_proverbs set beginning = 'لمشكّر شي', ending = 'ايدير شي في بلو'
where beginning = 'لمشكر شي' and ending = 'ايدير شي في بلو';
update public.game_proverbs set beginning = 'ألي وصّاك على أمك', ending = 'حگرك'
where beginning = 'ألي وصاك على أمك' and ending = 'حگرك';
update public.game_proverbs set beginning = 'الطير ألا من فرگو', ending = 'والعود ألا من عِرگو'
where beginning = 'الطير ألا من فرگو' and ending = 'والعود ألا من عرگو';
update public.game_proverbs set beginning = 'زين الصنعة', ending = 'إيعيّش'
where beginning = 'زين الصنعة' and ending = 'إيعيش';
update public.game_proverbs set beginning = 'المِسلّة ألا محبوكة', ending = 'ولى متروكة'
where beginning = 'المسلة ألا محبوكة' and ending = 'ولى متروكة';

-- the proverbs Hassan quotes
update public.proverbs set proverb = 'إشوف ألباسك اللي ما يعرف أباش متعشّي' where proverb = 'إشوف ألباسك اللي ما يعرف أباش متعشي';
update public.proverbs set proverb = 'خظّ الماء ايجيك الطين' where proverb = 'خظ الماء ايجيك الطين';
update public.proverbs set proverb = 'الضيف يتخط الخيم الي اتعشّيه' where proverb = 'الضيف يتخط الخيم الي اتعشيه';
update public.proverbs set proverb = 'كذبة وحدة تملّ مِزود والثانية ما دير فيه حب' where proverb = 'كذبة وحدة تمل مزود والثانية ما دير فيه حب';
update public.proverbs set proverb = 'المرسول ابرد الرص يغير ما يبرّد لخلاك' where proverb = 'المرسول ابرد الرص يغير ما يبرد لخلاك';
update public.proverbs set proverb = 'لولا العجلة ما يغصّ حد' where proverb = 'لولا العجلة ما يغص حد';
update public.proverbs set proverb = 'أللي بغاك وحّلك واللي كرهك روّحك' where proverb = 'أللي بغاك وحلك واللي كرهك روحك';
update public.proverbs set proverb = 'أللي شار الدُّون بلهون شك أن غابن وهو مغبون' where proverb = 'أللي شار الدون بلهون شك أن غابن وهو مغبون';
