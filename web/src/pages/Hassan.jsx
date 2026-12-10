import { useEffect, useRef, useState } from 'react';
import { db, ensureVisitor } from '../supabase.js';
import { playUrl, toWavBase64, wakeAudio } from '../audio.js';
import { useChannel, useSoon } from '../hooks.js';
import Face from '../components/Face.jsx';

const STAGE_HEARING = 1;
const STAGE_THINKING = 2;
const STAGE_VOICE = 3;
const STAGE_SLOW = 4;
const HEARING_MS = 1200;
const THINKING_MS = 3200;   // after the hearing
const SLOW_MS = 11000;      // from the tap: slower than usual
const STAGE_TEXT = {
  [STAGE_HEARING]: 'نسمع فيك…',
  [STAGE_THINKING]: 'نفكر…',
  [STAGE_VOICE]: 'نجهز الجواب…',
  [STAGE_SLOW]: 'ياخذ وقت اكثر من العادة، الصبر شوي',
};

function newKey() {
  return Math.random().toString(36).slice(2);  // crypto.randomUUID does not exist on plain http
}

export default function Hassan() {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recording, setRecording] = useState(false);
  const [talking, setTalking] = useState(false);
  const [text, setText] = useState('');
  const [log, setLog] = useState([]);       // newest first
  const [wall, setWall] = useState([]);
  const [here, setHere] = useState(0);
  const [stage, setStage] = useState(0);       // what Hassan is doing while we wait: 0 nothing, 1 hearing, 2 thinking, 3 making the voice, 4 slower than usual
  const busyRef = useRef(false);
  const waitingForRef = useRef('text');          // 'audio' or 'text': typed questions skip the hearing
  const heldRef = useRef(false);
  const recorderRef = useRef(null);
  const stopTimer = useRef(null);
  const presenceKey = useRef(newKey());

  function say(entry) {
    setLog(old => [{ key: newKey(), ...entry }, ...old]);
  }

  async function loadWall() {
    const { data, error } = await db.from('messages').select('id, heard, reply, audio_path, votes')
      .eq('shared', true).eq('hidden', false)
      .order('votes', { ascending: false }).order('created_at', { ascending: false }).limit(20);
    if (!error) setWall(data);
  }
  const loadWallSoon = useSoon(loadWall);

  useEffect(() => {
    ensureVisitor()
      .then(() => { setReady(true); loadWall(); })
      .catch(error => say({ text: 'ما گدّيت ندخل', note: error.message }));
    return () => {
      // leaving the page while recording: release the microphone
      heldRef.current = false;
      clearTimeout(stopTimer.current);
      const recorder = recorderRef.current;
      if (recorder && recorder.state === 'recording') {
        recorder.onstop = () => recorder.stream.getTracks().forEach(track => track.stop());
        recorder.stop();
      }
    };
  }, []);

  // The answer comes in one piece after about 8 seconds (ear 1, brain 3, voice 4), so the page walks through the
  // same steps by the clock. It is a guide, not a live report: the real times are in the note under the answer.
  useEffect(() => {
    if (!busy) {
      setStage(0);
      return undefined;
    }
    const heard = waitingForRef.current === 'audio';
    const timers = [];
    setStage(heard ? STAGE_HEARING : STAGE_THINKING);
    if (heard) timers.push(setTimeout(() => setStage(STAGE_THINKING), HEARING_MS));
    timers.push(setTimeout(() => setStage(STAGE_VOICE), (heard ? HEARING_MS : 0) + THINKING_MS));
    timers.push(setTimeout(() => setStage(STAGE_SLOW), SLOW_MS));
    return () => timers.forEach(clearTimeout);
  }, [busy]);

  useChannel(db, 'wall-talk', client => client.channel('wall-talk')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'shared=eq.true' }, loadWallSoon)
    .subscribe(), ready);

  const room = useChannel(db, 'room', client => {
    const channel = client.channel('room', { config: { presence: { key: presenceKey.current } } });
    channel.on('presence', { event: 'sync' }, () => setHere(Object.keys(channel.presenceState()).length))
      .on('broadcast', { event: 'wall' }, loadWallSoon)
      .subscribe(status => { if (status === 'SUBSCRIBED') channel.track({ here: true }); });
    return channel;
  }, ready);

  async function play(url) {
    setTalking(true);
    try {
      await playUrl(url, () => setTalking(false));
    } catch (error) {
      setTalking(false);
      say({ text: 'ما گدّيت، جرب مرة اخرى', note: error.message });
    }
  }

  async function ask(body) {
    if (busyRef.current) return;
    busyRef.current = true;
    waitingForRef.current = body.audio_b64 ? 'audio' : 'text';
    setBusy(true);
    // a typed question shows at once, so the page answers the tap before Hassan answers the question
    if (body.text) say({ text: body.text, mine: true });
    try {
      const { data, error } = await db.functions.invoke('hassan', { body });
      if (error) {
        let reason = error.message;
        try { reason = (await error.context.json()).error || reason; } catch (_) { /* not JSON */ }
        throw new Error(reason);
      }
      if (!body.text) say({ text: data.heard || '(ما سمعت شي)', mine: true });
      const t = data.timings;
      say({ text: data.reply, note: `ear ${t.ear}s · brain ${t.brain}s · voice ${t.voice}s · ${data.voice}`, turn: data });
      if (data.audio_url) play(data.audio_url);
    } catch (error) {
      say({ text: 'ما گدّيت، جرب مرة اخرى', note: error.message });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  async function share(entry) {
    const { error } = await db.rpc('share_message', { message_id: entry.turn.id });
    if (error) return;
    setLog(old => old.map(item => (item.key === entry.key ? { ...item, shared: true } : item)));
    loadWall();
  }

  async function correct(reply) {
    const wrong = window.prompt('شنهي الكلمة الغالطة؟', reply);
    if (!wrong) return;
    const right = window.prompt('كيف تنگال بالحسانية؟');
    if (!right) return;
    const { error } = await db.from('corrections')
      .insert({ wrong: wrong.slice(0, 200), right_text: right.slice(0, 200) });
    say({ text: error ? 'ما انحفظت' : 'مشكور، انحفظت', note: error ? error.message : '' });
  }

  async function vote(row) {
    const result = await db.from('votes').insert({ message_id: row.id });  // a second vote is refused by the database
    if (!result.error && room.current) room.current.send({ type: 'broadcast', event: 'laugh', payload: {} });
    loadWall();
  }

  async function startRecording() {
    if (busyRef.current || heldRef.current) return;
    heldRef.current = true;
    wakeAudio();
    let stream;
    try {
      if (!navigator.mediaDevices) throw new Error('المكرو يحتاج رابط https');
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (error) {
      heldRef.current = false;
      say({ text: 'ما گدّيت نسمعك', note: error.message });
      return;
    }
    // released while the browser was still opening the mic: record nothing
    if (!heldRef.current) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    const recorder = new MediaRecorder(stream);
    const chunks = [];
    recorder.ondataavailable = event => chunks.push(event.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach(track => track.stop());
      try {
        await ask({ audio_b64: await toWavBase64(new Blob(chunks, { type: recorder.mimeType })) });
      } catch (error) {
        say({ text: 'ما گدّيت، جرب مرة اخرى', note: error.message });
      }
    };
    recorderRef.current = recorder;
    recorder.start();
    setRecording(true);
    stopTimer.current = setTimeout(stopRecording, 20000);
  }

  function stopRecording() {
    heldRef.current = false;
    clearTimeout(stopTimer.current);
    const recorder = recorderRef.current;
    if (recorder && recorder.state === 'recording') {
      recorder.stop();
      setRecording(false);
    }
  }

  function send(event) {
    event.preventDefault();
    if (!text.trim() || busyRef.current || !ready) return;
    wakeAudio();
    ask({ text: text.trim() });
    setText('');
  }

  let label = 'اضغط واتكلم';
  if (recording) label = 'نسمع فيك…';
  if (busy) label = '…';

  return (
    <main className="page narrow center">
      <a className="back" href="#/">الرئيسية</a>
      <Face talking={talking} thinking={busy} />
      <p><em className="beta" lang="en">Beta</em></p>
      {/* keeps its room, so nothing jumps when the answer comes */}
      <div className="status" aria-live="polite">
        {stage > 0 && (
          <>
            <b>{STAGE_TEXT[stage]}</b>
            <span className="steps" aria-hidden="true">
              <i className={stage > STAGE_HEARING ? 'on' : stage === STAGE_HEARING ? 'now' : ''} />
              <i className={stage > STAGE_THINKING ? 'on' : stage === STAGE_THINKING ? 'now' : ''} />
              <i className={stage >= STAGE_VOICE ? 'now' : ''} />
            </span>
          </>
        )}
      </div>
      <button
        className={recording ? 'talk rec' : 'talk'}
        disabled={!ready || busy}
        onPointerDown={event => { event.currentTarget.setPointerCapture(event.pointerId); startRecording(); }}
        onPointerUp={stopRecording}
        onPointerCancel={stopRecording}
        onContextMenu={event => event.preventDefault()}
      >
        {label}
      </button>
      <form className="row-form" onSubmit={send}>
        <input value={text} onChange={event => setText(event.target.value)} maxLength={300} placeholder="ولا اكتب هون…" />
        <button disabled={!ready || busy}>ارسل</button>
      </form>
      <p className="muted">كلامك ينحفظ مكتوب (صوتك ما ينحفظ) باش حسان يتحسن</p>
      {here > 0 && <p className="muted">هون ظرك: {here}</p>}

      <section>
        {log.map(entry => (
          <div className={entry.mine ? 'bubble mine' : 'bubble'} key={entry.key}>
            {entry.text}
            {entry.note && <small>{entry.note}</small>}
            {entry.turn && (
              <div className="actions">
                {entry.turn.audio_url && <button onClick={() => play(entry.turn.audio_url)}>مرة اخرى 🔊</button>}
                <button disabled={entry.shared} onClick={() => share(entry)}>
                  {entry.shared ? 'ف الحيط ✓' : 'ديرها ف الحيط'}
                </button>
                <button onClick={() => correct(entry.turn.reply)}>صحح</button>
              </div>
            )}
          </div>
        ))}
      </section>

      <section>
        <h2>حيط حسان</h2>
        {wall.map(row => (
          <div className="bubble" key={row.id}>
            {row.reply}
            <small>{row.heard}</small>
            <div className="actions">
              {row.audio_path && (
                <button onClick={() => play(db.storage.from('audio').getPublicUrl(row.audio_path).data.publicUrl)}>🔊</button>
              )}
              <button onClick={() => vote(row)}>😂 {row.votes}</button>
            </div>
          </div>
        ))}
      </section>
    </main>
  );
}
