import { useEffect, useState } from 'react';
import { db, ensureVisitor } from '../supabase.js';
import { useChannel, useInterval, useSoon } from '../hooks.js';
import QrCode from '../components/QrCode.jsx';

export default function HassanScreen() {
  const [ready, setReady] = useState(false);
  const [note, setNote] = useState('');
  const [stats, setStats] = useState(null);
  const [wall, setWall] = useState([]);
  const [here, setHere] = useState(0);
  const [laughs, setLaughs] = useState([]);

  async function load() {
    const numbers = await db.rpc('room_stats');
    if (!numbers.error) setStats(numbers.data);
    const rows = await db.from('messages').select('id, heard, reply, votes')
      .eq('shared', true).eq('hidden', false)
      .order('votes', { ascending: false }).order('created_at', { ascending: false }).limit(9);
    if (!rows.error) setWall(rows.data);
  }
  const loadSoon = useSoon(load);

  useEffect(() => {
    ensureVisitor()
      .then(() => { setReady(true); load(); })
      .catch(error => setNote(error.message));
  }, []);
  useInterval(load, 15000, ready);  // in case a live update is missed

  function floatLaugh() {
    const laugh = { key: Math.random(), left: Math.random() * 90 };
    setLaughs(old => [...old.slice(-39), laugh]);
  }

  useChannel(db, 'wall-screen', client => client.channel('wall-screen')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: 'shared=eq.true' }, loadSoon)
    .subscribe(), ready);

  // this screen does not announce itself, so the count is phones only
  useChannel(db, 'room', client => {
    const channel = client.channel('room');
    channel.on('presence', { event: 'sync' }, () => setHere(Object.keys(channel.presenceState()).length))
      .on('broadcast', { event: 'laugh' }, () => { floatLaugh(); loadSoon(); })
      .on('broadcast', { event: 'wall' }, loadSoon)
      .subscribe();
    return channel;
  }, ready);

  let voice = '…';
  if (stats) voice = stats.voice_online ? '🟢' : '🟡';

  return (
    <main className="page screen">
      <header className="screen-top">
        <QrCode path="/hassan" />
        <div>
          <h1>كلم حسان 📱 <em className="beta" lang="en">Beta</em></h1>
          <dl className="numbers">
            <div><dd>{here}</dd><dt>هون ظرك</dt></div>
            <div><dd>{stats ? stats.turns : 0}</dd><dt>جواب</dt></div>
            <div><dd>{stats ? stats.laughs : 0}</dd><dt>😂</dt></div>
            <div><dd>{stats ? stats.learned : 0}</dd><dt>كلمة تعلمها</dt></div>
            <div><dd>{voice}</dd><dt>الصوت</dt></div>
          </dl>
        </div>
      </header>
      <p className="muted">{note}</p>
      <div className="grid">
        {wall.map(row => (
          <div className="bubble big" key={row.id}>
            <small>{row.heard}</small>
            {row.reply}
            <div>😂 {row.votes}</div>
          </div>
        ))}
      </div>
      {laughs.map(laugh => (
        <span className="laugh" key={laugh.key} style={{ left: laugh.left + 'vw' }}
          onAnimationEnd={() => setLaughs(old => old.filter(item => item.key !== laugh.key))}>
          😂
        </span>
      ))}
    </main>
  );
}
