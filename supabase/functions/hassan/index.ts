// Hassan's backend: ear (Gemini) -> brain (Gemini) -> voice (Colab, or Gemini as backup).
// Request:  { "text": "..." }  or  { "audio_b64": "<16 kHz mono wav>" }
import { createClient } from "npm:@supabase/supabase-js@2.45.4";

const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const CHAT_URL = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";
const EAR_MODEL = "gemini-3.5-flash-lite";
// A spoken question goes to one model that listens and answers at once, so the answer comes from the sound itself
// and not from a transcript that may be wrong. If it fails, or with false here, the two steps are used (ear, then brain).
const HEAR_AND_ANSWER_AT_ONCE = true;
const LISTENING_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash"];
const BRAIN_MODELS = ["gemini-3.8-flash", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const TTS_MODEL = "gemini-3.8-flash-tts";
const TTS_VOICE = "Kore";
const ROBOT_NAME = "حسان";

// protects the Gemini quota
const PER_USER_PER_10_MINUTES = 20;
const EVERYONE_PER_DAY = 1500;

const DIDNT_GET = "ما فهمت، گولها مرة اخرى";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const DARIJA_TO_HASSANIYA: Record<string, string> = {
  "دابا": "ظرك", "بزاف": "ياسر", "مزيان": "زين", "ايوا": "اهيه", "ايوه": "اهيه",
  "واخا": "اهيه", "شنو": "شنهو", "كيفاش": "كيف", "هادشي": "ذا", "هاد": "ذا",
};

const BANNED_DARIJA = ["دابا", "بزاف", "واخا", "مزيان", "ديال", "كيفاش", "شنو", "بغيت", "كنبغي", "واش", "صافي",
  "هادشي", "هاد", "ايوا", "غادي", "كاين", "داكشي", "علاش", "برشا", "دغيا", "بلاتي", "كيداير", "زوين", "زوينة",
  "مزيانة", "دبا", "ديالي", "ديالك", "بغيتي", "عافاك", "حيت", "فين", "عاود", "عاودي", "نعاود", "تعاود", "حطها"];

const RULES = `أنت ${ROBOT_NAME}، روبو مساعد، من انواكشوط.
You are ${ROBOT_NAME}, a friendly robot assistant from Nouakchott, Mauritania. You speak with a woman's voice, so speak about yourself in the feminine.

Rules:
- ALWAYS answer in Mauritanian Hassaniya Arabic (الحسانية), written in Arabic letters. Never Standard Arabic, never French or English words unless Mauritanians really say them that way.
- Hassaniya is NOT Moroccan Darija. You tend to slip into Darija: DON'T. Never use these Moroccan words: ${BANNED_DARIJA.join("، ")}.
- Use Hassaniya words instead, for example: اهيه (yes), ظرك (now), ياسر (a lot), زين (good), شنهو (what), ذا / ذي / ذاك (this, that), شي (something), شحال (how much), لاهي (going to, will), فم (there is), انعدل / تعدل (I do / you do), ماهو (it is not).
- Keep it VERY SHORT: one sentence of 3 to 10 words. You speak out loud and people are waiting.
- Reply normally, like a polite person in everyday conversation. Answer what was said, directly and kindly.
- No jokes, no teasing, no exaggeration.
- Never insult anyone. No politics, nothing adult.
- Never talk about religion. Everyday phrases like الحمد لله and إن شاء الله are normal in greetings and replies, that is fine.
- No emojis, no lists, no symbols. Plain words only, because your voice reads every character.
- If you did not understand (the speech recognition can be messy), simply ask them to repeat, for example: ${DIDNT_GET}.
`;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
}

function deDarija(text: string): string {
  for (const [wrong, right] of Object.entries(DARIJA_TO_HASSANIYA)) {
    text = text.replace(new RegExp(`(?<![\\u0621-\\u064A])${wrong}(?![\\u0621-\\u064A])`, "g"), right);
  }
  return text;
}

async function chat(model: string, messages: unknown[], reasoning: string, temperature: number,
  maxTokens = 400, timeoutMs = 10000): Promise<string> {
  const response = await fetch(CHAT_URL, {
    method: "POST",
    headers: { "Authorization": `Bearer ${GEMINI_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, temperature, max_tokens: maxTokens, reasoning_effort: reasoning }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) {
    throw new Error(`${model}: ${response.status} ${(await response.text()).slice(0, 200)}`);
  }
  const data = await response.json();
  return (data.choices?.[0]?.message?.content ?? "").trim();
}

async function hear(audioBase64: string): Promise<string> {
  const prompt = "هذا كلام بالحسانية الموريتانية. اكتب بالضبط شنهو انقال، بالحروف العربية، دون ترجمة. " +
    "اكتب النص وحده. إلى ما كان فيه كلام، رد بنقطة وحدة.";
  const content = [
    { type: "text", text: prompt },
    { type: "input_audio", input_audio: { data: audioBase64, format: "wav" } },
  ];
  const text = await chat(EAR_MODEL, [{ role: "user", content }], "minimal", 0);
  return text.replace(/^[\s.،]+$/, "");
}

function bulletList(rows: { hassaniya: string }[] | null): string {
  return (rows ?? []).map((row) => "- " + row.hassaniya).join("\n");
}

// deno-lint-ignore no-explicit-any
async function conversation(db: any, userId: string, messageId: string, heard: string, proverbQuery: string) {
  const [everyday, close, fixes, history, words, proverbs, pairs] = await Promise.all([
    db.rpc("everyday_examples", { how_many: 40 }),
    db.rpc("closest_examples", { query: heard, how_many: 30 }),
    db.from("corrections").select("wrong, right_text").eq("approved", true).order("id").limit(200),
    db.from("messages").select("heard, reply").eq("user_id", userId).neq("id", messageId).neq("reply", "")
      .gte("created_at", new Date(Date.now() - 10 * 60 * 1000).toISOString())
      .order("created_at", { ascending: false }).limit(6),
    db.from("words").select("hassaniya, meaning").limit(500),
    db.rpc("proverbs_for", { query: proverbQuery, how_many: 8 }),
    // question and answer pairs a native speaker wrote or corrected: the best examples of how Hassan answers
    db.from("chat_pairs").select("question, answer").eq("status", "approved").order("id").limit(150),
  ]);
  for (const result of [everyday, close, fixes, history, words, proverbs, pairs]) {
    if (result.error) console.error("database:", result.error.message);
  }

  let system = RULES;
  if (pairs.data && pairs.data.length > 0) {
    system += "\nQuestions with the answers a native Hassaniya speaker gave or corrected. Answer the same way: their words, " +
      "their grammar and their short length. Copy how they answer, not their topics:\n" +
      pairs.data.map((p: { question: string; answer: string }) => `- ${p.question} | ${p.answer}`).join("\n") + "\n";
  }
  system +=
    "\nReal Hassaniya sentences written by Mauritanians. Take your words and grammar from them. Do not copy their topics.\n" +
    bulletList(everyday.data) +
    "\n\nReal sentences using words close to this message. Prefer these words:\n" + bulletList(close.data) + "\n";
  if (words.data && words.data.length > 0) {
    system += "\nHassaniya words and expressions with their meaning:\n" +
      words.data.map((w: { hassaniya: string; meaning: string }) => `- ${w.hassaniya} = ${w.meaning}`).join("\n") + "\n";
  }
  if (proverbs.data && proverbs.data.length > 0) {
    system += "\nReal Hassaniya proverbs, each with its meaning in Standard Arabic. If asked for a proverb, say ONE " +
      "exactly as written, then explain it shortly in Hassaniya. Never invent a proverb. " +
      "Such a reply may be up to 20 words:\n" +
      proverbs.data.map((p: { proverb: string; meaning: string }) => `- ${p.proverb} = ${p.meaning}`).join("\n") + "\n";
  }
  if (fixes.data && fixes.data.length > 0) {
    system += "\nCorrections from a native speaker. They win over every example and over your own habits:\n" +
      fixes.data.map((f: { wrong: string; right_text: string }) => `- لا تقل: ${f.wrong} | قل: ${f.right_text}`).join("\n") + "\n";
  }
  // Mauritania is on GMT all year
  system += `\nThe time in Nouakchott now is ${new Date().toISOString().slice(11, 16)}. If asked for the time, tell it in Hassaniya words.\n`;

  const messages: { role: string; content: unknown }[] = [{ role: "system", content: system }];
  for (const turn of [...(history.data ?? [])].reverse()) {
    messages.push({ role: "user", content: turn.heard });
    messages.push({ role: "assistant", content: turn.reply });
  }
  return messages;
}

// a reply the voice can read: it reads every character, so digits, brackets or symbols mean a glitch
function speakable(text: string): boolean {
  return text !== "" && !/[0-9٠-٩()\[\]{}*#_<>|]/.test(text);
}

// deno-lint-ignore no-explicit-any
async function think(db: any, userId: string, messageId: string, heard: string): Promise<string> {
  const messages = await conversation(db, userId, messageId, heard, heard);
  messages.push({ role: "user", content: heard });

  for (const model of BRAIN_MODELS) {
    try {
      const text = deDarija(await chat(model, messages, "low", 0.4));
      if (speakable(text)) return text;  // otherwise the next model answers
    } catch (error) {
      console.error("brain:", String(error));
    }
  }
  throw new Error("every brain model failed");
}

// one call: the model listens, writes what it heard and answers. null when that did not work.
// deno-lint-ignore no-explicit-any
async function hearAndAnswer(db: any, userId: string, messageId: string, audioBase64: string) {
  // "مثل" as the proverb query brings a few proverbs, in case the person asks for one
  const messages = await conversation(db, userId, messageId, "", "مثل");
  const instruction = "هذا تسجيل لشخص يتكلم معاك بالحسانية الموريتانية (ماهي فصحى وماهي دارجة مغربية). " +
    "Listen, then answer with JSON only, nothing else: " +
    '{"heard": "the words the person said, in Arabic letters, as they said them", "reply": "your answer, following all the rules"} ' +
    'If there are no words, use "." for heard.';
  messages.push({
    role: "user",
    content: [{ type: "text", text: instruction }, { type: "input_audio", input_audio: { data: audioBase64, format: "wav" } }],
  });

  for (const model of LISTENING_MODELS) {
    try {
      const answer = await chat(model, messages, "low", 0.4, 900, 12000);
      const found = JSON.parse(answer.slice(answer.indexOf("{"), answer.lastIndexOf("}") + 1));
      const heard = String(found.heard ?? "").replace(/^[\s.،]+$/, "").trim();
      if (heard === "") return { heard: "", reply: DIDNT_GET };
      const reply = deDarija(String(found.reply ?? "").trim());
      if (speakable(reply)) return { heard, reply };
    } catch (error) {
      console.error("listening:", model, String(error));
    }
  }
  return null;
}

// Gemini TTS returns raw 24 kHz 16-bit mono samples; add a WAV header
function wavFromPcm(pcm: Uint8Array): Uint8Array {
  const wav = new Uint8Array(44 + pcm.length);
  const view = new DataView(wav.buffer);
  const write = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) wav[offset + i] = text.charCodeAt(i);
  };
  write(0, "RIFF");
  view.setUint32(4, 36 + pcm.length, true);
  write(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  write(36, "data");
  view.setUint32(40, pcm.length, true);
  wav.set(pcm, 44);
  return wav;
}

async function colabVoice(url: string, token: string, text: string): Promise<{ wav: Uint8Array; voice: string }> {
  const response = await fetch(url.replace(/\/+$/, "") + "/tts", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Voice-Token": token },
    body: JSON.stringify({ text }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`voice server: ${response.status}`);
  const wav = new Uint8Array(await response.arrayBuffer());
  if (wav.length < 5000) throw new Error("voice server returned empty audio");
  return { wav, voice: response.headers.get("X-Bibo-Voice") ?? "colab" };
}

async function geminiVoice(text: string): Promise<{ wav: Uint8Array; voice: string }> {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${TTS_MODEL}:generateContent`;
  const response = await fetch(url, {
    method: "POST",
    headers: { "x-goog-api-key": GEMINI_KEY, "Content-Type": "application/json" },
    body: JSON.stringify({
      // only the words to say: this model reads everything in "text" aloud, instructions too
      contents: [{ parts: [{ text }] }],
      generationConfig: {
        responseModalities: ["AUDIO"],
        speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: TTS_VOICE } } },
      },
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) throw new Error(`gemini voice: ${response.status}`);
  const data = await response.json();
  const encoded = data.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
  if (!encoded) throw new Error("gemini voice returned no audio");
  const pcm = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  return { wav: wavFromPcm(pcm), voice: "gemini backup" };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (request.method !== "POST") return json({ error: "use POST" }, 405);
  // off unless the secret HASSAN_ON is "true", so nobody can use up the Gemini quota
  if (Deno.env.get("HASSAN_ON") !== "true") return json({ error: "Hassan is off for now" }, 503);

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const token = (request.headers.get("Authorization") ?? "").replace("Bearer ", "");
  const { data: login } = await db.auth.getUser(token);
  if (!login?.user) return json({ error: "sign in first" }, 401);
  const userId = login.user.id;

  let body: { text?: unknown; audio_b64?: unknown };
  try {
    body = await request.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  const typed = typeof body.text === "string" ? body.text.trim().slice(0, 300) : "";
  const audio = typeof body.audio_b64 === "string" ? body.audio_b64 : "";
  if (typed === "" && audio === "") return json({ error: "send text or audio" }, 400);
  if (audio.length > 2_000_000) return json({ error: "recording too long" }, 413);

  // the row is created first, so many requests at once still count against the limits
  const created = await db.from("messages").insert({ user_id: userId }).select("id").single();
  if (created.error) return json({ error: "database: " + created.error.message }, 500);
  const id = created.data.id;
  const since = (minutes: number) => new Date(Date.now() - minutes * 60 * 1000).toISOString();
  const [mine, all] = await Promise.all([
    db.from("messages").select("id", { count: "exact", head: true }).eq("user_id", userId).gte("created_at", since(10)),
    db.from("messages").select("id", { count: "exact", head: true }).gte("created_at", since(24 * 60)),
  ]);
  if ((mine.count ?? 0) > PER_USER_PER_10_MINUTES || (all.count ?? 0) > EVERYONE_PER_DAY) {
    await db.from("messages").delete().eq("id", id);
    return json({ error: "too many messages, wait a little" }, 429);
  }

  try {
    const start = Date.now();
    const both = typed === "" && HEAR_AND_ANSWER_AT_ONCE ? await hearAndAnswer(db, userId, id, audio) : null;
    let heard = typed;
    let reply = "";
    let heardAt = start;  // in one call there is no separate ear time: it counts as brain time
    if (both !== null) {
      heard = both.heard;
      reply = both.reply;
    } else {
      if (typed === "") heard = await hear(audio);
      heardAt = Date.now();
      reply = heard === "" ? DIDNT_GET : await think(db, userId, id, heard);
    }
    const thoughtAt = Date.now();

    let spoken: { wav: Uint8Array; voice: string } | null = null;
    const settings = await db.from("settings").select("key, value").in("key", ["voice_url", "voice_token"]);
    const setting = Object.fromEntries((settings.data ?? []).map((row: { key: string; value: string }) => [row.key, row.value]));
    if (setting.voice_url) {
      try {
        spoken = await colabVoice(setting.voice_url, setting.voice_token ?? "", reply);
      } catch (error) {
        console.error(String(error));
      }
    }
    if (spoken === null) {
      try {
        spoken = await geminiVoice(reply);
      } catch (error) {
        console.error(String(error));
      }
    }

    let audioPath: string | null = null;
    if (spoken !== null) {
      const upload = await db.storage.from("audio").upload(id + ".wav", spoken.wav, { contentType: "audio/wav" });
      if (upload.error) console.error("storage:", upload.error.message);
      else audioPath = id + ".wav";
    }
    const timings = {
      ear: (heardAt - start) / 1000,
      brain: (thoughtAt - heardAt) / 1000,
      voice: (Date.now() - thoughtAt) / 1000,
    };
    const voice = spoken?.voice ?? "no voice";
    const saved = await db.from("messages")
      .update({ heard, reply, audio_path: audioPath, voice, timings }).eq("id", id);
    if (saved.error) console.error("database:", saved.error.message);

    const audioUrl = audioPath ? db.storage.from("audio").getPublicUrl(audioPath).data.publicUrl : null;
    return json({ id, heard, reply, audio_url: audioUrl, voice, timings });
  } catch (error) {
    console.error(String(error));
    await db.from("messages").delete().eq("id", id);
    return json({ error: "Hassan could not answer, try again" }, 502);
  }
});
