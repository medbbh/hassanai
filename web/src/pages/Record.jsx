import { useEffect, useRef, useState } from 'react';
import { readerDb } from '../supabase.js';
import { toStudioWav, wakeAudio } from '../audio.js';
import AdminGate from '../components/AdminGate.jsx';

const LONGEST_SECONDS = 25;  // a recording left running stops by itself
// raw sound is better for training a voice, so the phone's clean up filters are off
const MICROPHONE = { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false };

export default function Record() {
  return (
    <AdminGate client={readerDb} check="is_reader">
      {signOut => <Studio signOut={signOut} />}
    </AdminGate>
  );
}

function Studio({ signOut }) {
  const [lines, setLines] = useState(null);
  const [takes, setTakes] = useState({});         // line id -> { text, path, seconds }
  const [at, setAt] = useState(0);                // which line is on the screen
  const [phase, setPhase] = useState('ready');    // ready | recording | working | check | saving
  const [take, setTake] = useState(null);         // the new recording: { wav, seconds, peak, url }
  const [problem, setProblem] = useState('');
  const [edit, setEdit] = useState(null);         // the words being corrected, or null
  const recorder = useRef(null);
  const userId = useRef(null);

  async function load() {
    const session = await readerDb.auth.getSession();
    userId.current = session.data.session?.user.id;
    const all = await readerDb.from('reading_lines').select('*').order('id');
    const done = await readerDb.from('reading_takes').select('line_id, text, path, seconds');
    const error = all.error || done.error;
    if (error) {
      setProblem(error.message);
      return;
    }
    const byLine = {};
    for (const row of done.data) byLine[row.line_id] = row;
    setTakes(byLine);
    setLines(all.data);
    setAt(nextOpen(all.data, byLine, 0));
  }

  useEffect(() => {
    load();
    return () => {
      // leaving the page lets go of the microphone
      if (recorder.current && recorder.current.state === 'recording') recorder.current.stop();
    };
  }, []);

  function forget() {
    if (take) URL.revokeObjectURL(take.url);
    setTake(null);
    setPhase('ready');
    setProblem('');
    setEdit(null);
  }

  async function record() {
    forget();
    setPhase('working');  // so a second tap cannot open the microphone twice
    wakeAudio();
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: MICROPHONE });
    } catch (error) {
      setProblem('خلي المتصفح يسمع الميكروفون (' + error.name + ')');
      setPhase('ready');
      return;
    }
    const chunks = [];
    const current = new MediaRecorder(stream, { audioBitsPerSecond: 128000 });
    const stopLater = setTimeout(() => current.state === 'recording' && current.stop(), LONGEST_SECONDS * 1000);
    current.ondataavailable = event => chunks.push(event.data);
    current.onstop = async () => {
      clearTimeout(stopLater);
      stream.getTracks().forEach(track => track.stop());
      setPhase('working');
      try {
        const made = await toStudioWav(new Blob(chunks, { type: current.mimeType }));
        setTake({ ...made, url: URL.createObjectURL(made.wav) });
        setPhase('check');
      } catch {  // stopped so fast that there is no sound to read
        setProblem('ما تسجلت، جربي مرة اخرى');
        setPhase('ready');
      }
    };
    recorder.current = current;
    current.start();
    setPhase('recording');
  }

  // writes the take (or the skip, with no path) and goes to the next open line
  async function keep(line, path, seconds) {
    const row = { user_id: userId.current, line_id: line.id, text: shown(line), path, seconds };
    const { error } = await readerDb.from('reading_takes').upsert(row, { onConflict: 'user_id,line_id' });
    if (error) return error;
    const updated = { ...takes, [line.id]: row };
    setTakes(updated);
    forget();
    setAt(nextOpen(lines, updated, at + 1));
    return null;
  }

  async function save(line) {
    setPhase('saving');
    const path = userId.current + '/' + line.id + '.wav';
    const upload = await readerDb.storage.from('recordings')
      .upload(path, take.wav, { upsert: true, contentType: 'audio/wav', cacheControl: '0' });  // a redo replaces the file
    let error = upload.error;
    if (!error) error = await keep(line, path, Math.round(take.seconds * 100) / 100);
    if (error) {
      setProblem('ما تحفظت، جربي مرة اخرى (' + error.message + ')');
      setPhase('check');
    }
  }

  async function skip(line) {
    const error = await keep(line, null, 0);
    if (error) setProblem(error.message);
  }

  // saves the corrected words; the uploaded line stays as it was. A new recording on the screen is kept.
  async function correct(line) {
    const words = edit.replace(/[|\s]+/g, ' ').trim();
    const fixed = words === line.text ? null : words;
    const { data, error } = await readerDb.from('reading_lines').update({ fixed }).eq('id', line.id).select('id');
    if (error || data.length === 0) {
      setProblem('ما تحفظ التصحيح، جربي مرة اخرى' + (error ? ' (' + error.message + ')' : ''));
      return;
    }
    setLines(lines.map(other => other.id === line.id ? { ...other, fixed } : other));
    setEdit(null);
    setProblem('');
  }

  function goTo(number) {
    forget();
    setAt(number);
  }

  if (!lines) return <main className="page narrow center"><p className="muted">{problem}</p></main>;

  const recorded = lines.filter(one => isRecorded(one, takes[one.id])).map(one => takes[one.id]);
  const minutes = Math.floor(recorded.reduce((sum, row) => sum + Number(row.seconds), 0) / 60);
  const line = lines[at];  // nothing when every line is done
  const saved = !!line && isRecorded(line, takes[line.id]);
  const outdated = !!line && isOutdated(line, takes[line.id]);
  const busy = phase === 'recording' || phase === 'working' || phase === 'saving';

  let advice = '';
  if (take && take.peak < 0.02) advice = 'الصوت ضعيف، گربي التلفون';
  if (take && take.peak > 0.99) advice = 'الصوت گوي ياسر، بعدي التلفون شوي';
  const tooShort = !!take && take.seconds < 0.7;
  if (tooShort) advice = 'گصير ياسر، سجليها مرة اخرى';

  return (
    <main className="page narrow center">
      <div className="top">
        <span className="muted">{recorded.length} من {lines.length}، {minutes} دقيقة</span>
        <button className="quiet small" disabled={busy} onClick={signOut}>اخرج</button>
      </div>
      <div className="meter" aria-hidden="true"><i style={{ width: 100 * recorded.length / lines.length + '%' }} /></div>

      {!line && <p className="note">تمو كاملين، مشكورة</p>}
      {line && (
        <>
          <div className="proverb-card"><div className="beginning read">{shown(line)}</div></div>
          {edit === null && (phase === 'ready' || phase === 'check') && (
            <button className="link" onClick={() => setEdit(shown(line))}>صححي الكلام</button>
          )}
          {edit !== null && (
            <div className="stack">
              <textarea aria-label="صححي الكلام" rows="3" maxLength="200" autoFocus
                value={edit} onChange={event => setEdit(event.target.value)} />
              <button disabled={edit.replace(/[|\s]+/g, '') === ''} onClick={() => correct(line)}>احفظي التصحيح</button>
              <button className="quiet" onClick={() => setEdit(null)}>خليها كيف كانت</button>
            </div>
          )}
          <p className="muted saved">{saved ? 'مسجلة ✓' : outdated ? 'تبدل الكلام، سجليها مرة اخرى' : ''}</p>

          {edit === null && (phase === 'ready' || phase === 'working') && (
            <button className="talk" disabled={phase === 'working'} onClick={record}>سجلي 🎙️</button>
          )}
          {phase === 'recording' && (
            <button className="talk rec" onClick={() => recorder.current.stop()}>وقفي ⏹</button>
          )}
          {edit === null && (phase === 'check' || phase === 'saving') && (
            <div className="stack">
              <audio controls src={take.url} />
              <button className="talk" disabled={tooShort || phase === 'saving'} onClick={() => save(line)}>احفظيها ✓</button>
              <button className="quiet" disabled={phase === 'saving'} onClick={record}>سجليها مرة اخرى</button>
            </div>
          )}
          <p className="note" aria-live="polite">{advice}</p>
        </>
      )}

      <div className="record-moves">
        <button className="link" disabled={busy || at === 0} onClick={() => goTo(at - 1)}>الي فاتت</button>
        {line && saved && <button className="link" disabled={busy} onClick={() => goTo(nextOpen(lines, takes, at + 1))}>التالية</button>}
        {line && !saved && <button className="link" disabled={busy} onClick={() => skip(line)}>تخطيها</button>}
      </div>
      <p className="muted">سجلي ف بلاصة ما فيها حس، وگوليها كيف كلامك العادي.</p>
      <p className="muted">{problem}</p>
    </main>
  );
}

// the words on the screen: the correction if there is one
function shown(line) {
  return line.fixed || line.text;
}

// a recording counts only if it was read from the words as they are now
function isRecorded(line, take) {
  return !!take && !!take.path && take.text === shown(line);
}

function isOutdated(line, take) {
  return !!take && !!take.path && take.text !== shown(line);
}

// the first line from `start` still to be recorded and not skipped; goes round once
function nextOpen(lines, takes, start) {
  for (let step = 0; step < lines.length; step++) {
    const number = (start + step) % lines.length;
    const take = takes[lines[number].id];
    if (!take || isOutdated(lines[number], take)) return number;
  }
  return lines.length;
}
