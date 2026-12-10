# حسان (Hassan): a Hassaniya talking robot

Hold the button, talk in Hassaniya, and Hassan answers out loud in Hassaniya.

## How it works

| Part | Where it runs |
|---|---|
| Login | Supabase Auth (anonymous for phones, email and password for the admin) |
| Ear and brain | Edge Function `supabase/functions/hassan`, calling Gemini |
| Sentences, corrections, conversations, votes | Postgres with row level security; `pg_trgm` finds the closest sentences |
| Spoken replies | Supabase Storage |
| Live wall, 😂 votes, people in the room | Supabase Realtime (database changes, presence, broadcast) |
| Voice | Colab voice server (`builder-day/colab/bibo_voice_server.ipynb`), with Gemini TTS as backup |
| Voice link | The notebook registers it in Postgres every minute |

## Web app (React)

One React app in `web/` (Vite, any static host). The home page lists Hassan and the two games.

| Address | Page |
|---|---|
| `#/` | home |
| `#/hassan` | talk to Hassan |
| `#/game` | proverb game, on the phone |
| `#/game/host` | QR code and ranking, on the projector |
| `#/game/best` | ranking of all players |
| `#/photo` | photo game, on the phone |
| `#/photo/host` | photo game QR code and ranking, on the projector |
| `#/hassan/screen` | Hassan on the projector |
| `#/admin` | photos and their names, approve answers and corrections, hide wall messages, remove players |
| `#/record` | record the reading list (readers only) |

## Hassan is off for now

The home page shows it as «قريبا» (soon, not clickable), its pages are closed and the Edge Function refuses every request. To bring it back, set `HASSAN_ON` to `true` in `web/src/features.js` and run `npx supabase secrets set HASSAN_ON=true --project-ref YOUR_PROJECT_REF`.

## Proverb game (لعبة الأمثال)

Each player sees the start of a Hassaniya proverb and picks the ending; faster right answers score more. Everyone plays their own game: 7 questions, 10 seconds each, and the answer shows for 5. A player can quit at any time. One ranking stays all the time, with each player's best score in one game, starting at 0. It uses only Supabase (no AI, no Colab).

- `#/game`: the phones, with the ranking before and after a game.
- `#/game/host`: optional big screen with the QR code and the top 10, updated with Supabase Realtime. No sign-in.
- `#/game/best`: the whole ranking.
- `#/admin`: remove a player with a rude name.
- `supabase/migrations/20261130110000_solo_game.sql`: the rules. The right answer stays in the database until the player answered or the time ran out, and a player does not get the same proverb again until they had all of them.

Before a room event, raise the anonymous sign-in limit in the dashboard (Authentication > Rate Limits). By default it is 30 per hour for one IP address, and a venue Wi-Fi is one address.

## Photo game (حليلك ذ اسمو)

A photo appears and the player types its Hassaniya name: 3 tries and 30 seconds, 7 photos in a game. An earlier try scores more (900, 600 or 300, plus up to 200 for speed), and the answer shows after the third miss or when the time ends. It has its own ranking.

- The database checks the answers, so players cannot read them. The check is forgiving, because answers are typed:
  - Counted as the same: vowel marks and ء, أ إ آ and ا, ؤ and و, ئ ى and ي, ة and ه (and ا at the end of a word), گ ق and ك, ض and ظ, a doubled letter, spaces, and a word with or without ال or a first ل.
  - A name of 4 to 6 letters forgives one wrong, missing or extra letter, a longer one forgives two, and a 3 letter name only an extra one.
  - In a two word answer, one word that is exactly the name is enough.
- `#/admin`: add a photo (it is shrunk to 900 pixels in the browser), change its names, hide or delete it, and accept wrong answers that are right.
- The photos are in the public Storage bucket `photos` under random names.
- `supabase/migrations/20261201130000_photo_game.sql`: the rules.

The starting photos are listed in `photos.tsv`. To prepare and upload them to a new database: `python photo_setup.py upload` (needs Pillow).

## Recording page

`#/record` collects voice recordings: a signed-in reader sees one line at a time, records it, listens and saves. It is not linked from the home page. Progress is kept, so the reader can stop and come back.

- The lines come from `reading_list.txt`, one per line (git ignores it).
- The reader can correct the words of a line. The correction is stored beside the uploaded text (`supabase/migrations/20261130130000_line_fixes.sql`), and a recording made before a correction does not count until it is recorded again.
- The recordings are WAV files (24 kHz, mono) in the private Storage bucket `recordings`. Row level security lets only accounts in the `readers` table add and play their own files.
- `supabase/migrations/20261130120000_recording.sql`: the tables, the bucket and the rules.

Set up: add the reader in the dashboard (Authentication > Users > Add user, tick auto confirm), then run:

```powershell
python supabase_setup.py reader her@example.com
python supabase_setup.py lines
```

To download the recordings and their text into `recording/` (git ignores it): `python supabase_setup.py recordings`. It also writes the corrections to `recording/corrected_lines.tsv`.

## Question and answer pairs (for Hassan's brain)

The pairs were corrected on a review page (since removed) by medbbh: 34 approved, 60 deleted, the rest still drafts. Only approved pairs are meant as examples and as the answer key when comparing models. The same pairs can be read from the `chat_pairs` table with the service key.

- `chat_pairs_draft.py` asks Gemini for drafts (`python chat_pairs_draft.py 3` is three calls of about 10 pairs; add `upload` to send them to the `chat_pairs` table). It shows Gemini only sentences from AI for RIM (MIT), skips pairs with Moroccan or Tunisian words, religion, politics or jokes, and keeps its output in `chat_pairs_draft.jsonl` (git ignores it).
- The table keeps the first draft beside the corrected words (`draft_question`, `draft_answer`), so we can measure how much a model needed fixing: `supabase/migrations/20261202000000_chat_pairs.sql`.

## Set up once

1. In `.env` (git ignores it), set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `SUPABASE_DB_PASSWORD` and `VOICE_TOKEN` (any long random text).
2. In the Supabase dashboard, turn on anonymous sign-ins.
3. Put the URL and publishable key in `web/src/supabase.js` and in the last cell of the notebook.
4. Run:

```powershell
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --remote YOUR_PROJECT_REF
npx supabase secrets set GEMINI_API_KEY=your_gemini_key
npx supabase functions deploy hassan --use-api
python supabase_setup.py
```

5. Admin account: in the dashboard, Authentication > Users > Add user (tick auto confirm), then `python supabase_setup.py admin you@example.com`.

## Every time

1. Upload the notebook to Colab and follow the steps at its top (T4 GPU, Run all).
2. Start the pages:

```powershell
cd web
npm install
npm run dev
```

Open http://localhost:5500. For phones on the same Wi-Fi, open the Network address that Vite prints (the phone mic needs https, typing works). To publish, run `npm run build` and host the `web/dist` folder.

## Teach Hassan

- Visitors suggest corrections on the talk page; approve them on the admin page.
- Or add lines to `corrections.tsv` (wrong, a Tab, then right) and `words.tsv` (Hassaniya, a Tab, meaning), then run `python supabase_setup.py`.

## Privacy

Recordings are sent to Google (Gemini). Conversations are stored in Supabase.

## Data and credits

Thank you to the people who shared this work. The app reads its data from the Supabase database.

`hassaniya_examples.jsonl` and `hassaniya_proverbs.jsonl` are not in this repository. To fill a new database, get the data from the sources below and save it next to `supabase_setup.py`, one JSON object per line: `{"hassaniya": "...", "source": "..."}` for sentences and `{"proverb": "...", "meaning": "..."}` for proverbs. Without them the script skips those two tables.

### Text

| What | Source | License |
|---|---|---|
| 3,321 sentences in `hassaniya_examples.jsonl` | [AI for RIM](https://huggingface.co/datasets/Emin009/AI-for-RIM) by Emin009 (the Hassaniya side) | MIT |
| 2,915 sentences in `hassaniya_examples.jsonl` | [DAH](https://huggingface.co/datasets/hassan-IA/dah) by Ahlam Abdelkader, Emani Babe and Oumoukelthoum Sidenna (Hassan-IA), adapted from [Tatoeba](https://tatoeba.org) | No license stated on the dataset page |
| 210 proverbs and meanings in `hassaniya_proverbs.jsonl` | [amthal-hassaniya](https://huggingface.co/datasets/ahmed02mk/amthal-hassaniya) by ahmed02mk, taken from موسوعة الأمثال الحسانية by بكار ولد احمدو | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 45 game proverbs | the same amthal-hassaniya dataset and book | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| 20 game proverbs | collected by medbbh from [ملخص كتاب موسوعة الأمثال الحسانية](https://zad99.com/?p=5680) by سيد محمد, موقع زاد الحق (the page credits the book to بكار ولد احمدو) | No reuse license found |
| First 43 lines of `words.tsv` | the video [The Sound of the Hassaniya Arabic dialect](https://youtu.be/dhezXZR24NM) by ILoveLanguages! | |
| Last 15 lines of `words.tsv` | everyday expressions noticed in Hassaniya stories shared on Facebook, meanings checked by medbbh (the stories are not in this repository) | |
| `corrections.tsv` | medbbh | |
| 2,457 conversations in `alexandria_mr.jsonl` (not in git) | [Alexandria](https://huggingface.co/datasets/UBC-NLP/alexandria), the Mauritania part, by UBC-NLP and 55 contributors from 13 Arab countries (ACL 2026), English conversations translated into Hassaniya by native speakers | [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/), non-commercial only |
| Question and answer pairs in the `chat_pairs` table | drafted by Gemini with the sources above as examples, then corrected by medbbh. Not published | |

Changes to the proverbs: a filtered selection; for the game, each one is split into a beginning and an ending; spelling adjusted to Mauritanian Hassaniya, with گ and some vowel marks.

### Photos

The photo game's starting photos, from Wikimedia Commons and Flickr. All were resized, and the ones marked cropped were cut. Licenses: [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/), [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/), [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) and [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). Our changed copies of BY-SA photos are shared under the same license. The game shows each photo's credit after the answer. The home page card shows rahla-camel, resized but not cut (`web/src/assets/rahla.jpg`), with a small credit on the photo.

- [gdah](https://commons.wikimedia.org/wiki/File:Gdah1.jpg): Bertramz, CC BY-SA 3.0
- [berrad-green](https://commons.wikimedia.org/wiki/File:Adrar_teapot_(Mauritania).jpg): Ji-Elle, CC BY-SA 3.0
- [henna](https://commons.wikimedia.org/wiki/File:Main_au_henn%C3%A9_-_Mauritanie.jpg): MarionLavabre, CC BY-SA 4.0
- [rahla-workshop](https://commons.wikimedia.org/wiki/File:Tidjikja,rahla2.jpg): Bertramz, CC BY-SA 3.0
- [dwaya](https://commons.wikimedia.org/wiki/File:%D8%A7%D9%84%D8%AF%D9%88%D8%A7%D8%AA.jpg): عــبـدالـله الـدي, CC BY-SA 4.0
- [dhamet](https://commons.wikimedia.org/wiki/File:Mauritanian_checkers.jpg): Ferdinand Reus from Arnhem, Holland, CC BY-SA 2.0
- [atay](https://commons.wikimedia.org/wiki/File:Tea_ceremony,_Mauritania.jpg): Valerian Guillot, CC BY 2.0, cropped
- [kas-tray](https://commons.wikimedia.org/wiki/File:The_Mauritania_tea.jpg): Dahi tlb, CC BY-SA 4.0, cropped
- [daraa](https://commons.wikimedia.org/wiki/File:Mauritanian_with_Saharan_blue_daraa.jpg): IssamBarhoumi, CC BY-SA 4.0, cropped
- [lawh](https://commons.wikimedia.org/wiki/File:Madrasah_pupils_in_Mauritania.jpg): Ferdinand Reus from Arnhem, Holland, CC BY-SA 2.0, cropped
- [khayma-white](https://commons.wikimedia.org/wiki/File:Kha%C3%AFma-Dunes_d%27Ajouer.jpg): Ji-Elle, CC BY-SA 4.0
- [khayma-black](https://commons.wikimedia.org/wiki/File:Ouadane_1997_20.jpg): LBM1948, CC BY-SA 4.0
- [berrad-fire](https://www.flickr.com/photos/91418149@N03/14767031815): M1key.me, CC BY 2.0
- [kas-hand](https://commons.wikimedia.org/wiki/File:%D8%B4%D8%A7%D9%8A_%D9%85%D9%88%D8%B1%D9%8A%D8%AA%D8%A7%D9%86%D9%8A.jpg): Lemaiin, CC BY-SA 4.0
- [rahla-camel](https://commons.wikimedia.org/wiki/File:Tidjikja,rahla1.jpg): Bertramz, CC BY-SA 3.0
- [khraz](https://commons.wikimedia.org/wiki/File:Kiffabeads.jpg): User:Pschemp, CC BY-SA 3.0
- [ardin](https://commons.wikimedia.org/wiki/File:20150705-TFF-Rudolstadt-Noura-Mint-Seymali-7444.jpg): Carstor, CC BY 3.0, cropped
- [rkiza](https://commons.wikimedia.org/wiki/File:Int%C3%A9rieur_de_kha%C3%AFma-Mauritanie_(1).jpg): Ji-Elle, CC BY-SA 4.0
- [tbal](https://commons.wikimedia.org/wiki/File:%D8%A7%D9%84%D9%83%D8%AF%D8%AD%D8%A9_%D9%88_%D8%A7%D9%84%D8%B7%D8%A8%D9%84.jpg): Dahim Muhmd, CC BY-SA 4.0
- [ardin-1965](https://commons.wikimedia.org/wiki/File:Photo_Mauritanian_women%27s_orchestra_at_a_wedding_party_in_the_Adrar_region_1965_-_Touring_Club_Italiano_BBC_24.jpg): Unknown author, Touring Club Italiano, CC BY-SA 4.0, cropped
- [gerba-1960](https://commons.wikimedia.org/wiki/File:Photo_A_boy_with_a_goatskin_wineskin_watering_some_plants_1960_-_Touring_Club_Italiano_BBC_15.jpg): Unknown author, Touring Club Italiano, CC BY-SA 4.0, cropped

### Voice (non-commercial only)

- [OmniVoice](https://huggingface.co/k2-fsa/OmniVoice) by k2-fsa: code under Apache 2.0, model weights CC BY-NC.
- [Hassaniya-TTS](https://huggingface.co/zein114/Hassaniya-TTS) by zein114, a LoRA on OmniVoice: CC BY-NC (from its base model and training data).
- [SAWT RIM](https://huggingface.co/oubeida/sawt-rim-hassaniya) by oubeida, a LoRA on OmniVoice: the base model and data terms apply.
- Training data of both LoRAs: Mohamed Lamine Bewa, MauriAI, [Hassaniya Read Speech v1](https://huggingface.co/datasets/MauriAI-lab/hassaniya-read-speech-v1) (2026), CC BY-NC 4.0.
- The reference voice is a private recording, used with the speaker's permission. It is not in this repository.

### Software

Google Gemini API; React, Vite, supabase-js and qrcode-generator (MIT); the fonts IBM Plex Sans Arabic and Reem Kufi (SIL Open Font License) from Google Fonts.
