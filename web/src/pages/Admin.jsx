import { useEffect, useState } from 'react';
import { adminDb } from '../supabase.js';
import { useChannel, useInterval } from '../hooks.js';
import AdminGate from '../components/AdminGate.jsx';
import PhotoAdmin from '../components/PhotoAdmin.jsx';

export default function Admin() {
  return <AdminGate>{signOut => <Panel signOut={signOut} />}</AdminGate>;
}

function Panel({ signOut }) {
  const [fixes, setFixes] = useState([]);
  const [wall, setWall] = useState([]);
  const [players, setPlayers] = useState([]);
  const [note, setNote] = useState('');
  const room = useChannel(adminDb, 'room', client => client.channel('room').subscribe());

  async function load() {
    const pending = await adminDb.from('corrections').select('id, wrong, right_text')
      .eq('approved', false).order('id').limit(100);
    if (!pending.error) setFixes(pending.data);
    const shared = await adminDb.from('messages').select('id, heard, reply')
      .eq('shared', true).eq('hidden', false).order('created_at', { ascending: false }).limit(50);
    if (!shared.error) setWall(shared.data);
    // everyone from both games, each person once
    const everyone = new Map();
    for (const table of ['best_players', 'photo_players']) {
      const ranking = await adminDb.from(table).select('user_id, name').order('score', { ascending: false });
      if (ranking.error) return;
      for (const player of ranking.data) everyone.set(player.user_id, player);
    }
    setPlayers(Array.from(everyone.values()));
  }
  useEffect(() => { load(); }, []);
  useInterval(load, 10000);

  async function review(id, accept) {
    const { error } = await adminDb.rpc('review_correction', { correction_id: id, accept });
    setNote(error ? error.message : '');
    load();
  }

  async function hide(id) {
    const { error } = await adminDb.rpc('hide_message', { message_id: id });
    setNote(error ? error.message : '');
    // tell phones and the screen to reload
    if (room.current) room.current.send({ type: 'broadcast', event: 'wall', payload: {} });
    load();
  }

  async function remove(player) {
    if (!window.confirm('امسح ' + player.name + '؟')) return;
    const { error } = await adminDb.rpc('remove_player', { player: player.user_id });
    setNote(error ? error.message : '');
    load();
  }

  return (
    <main className="page narrow">
      <button className="quiet" onClick={signOut}>اخرج</button>
      <p className="muted">{note}</p>
      <h2>لاعبين</h2>
      <div className="names">
        {players.map(player => (
          <button className="quiet" key={player.user_id} onClick={() => remove(player)}>{player.name} ✕</button>
        ))}
      </div>
      <PhotoAdmin />
      <h2>تصحيحات تنتظر</h2>
      {fixes.map(row => (
        <div className="bubble" key={row.id}>
          {row.wrong} ← {row.right_text}
          <div className="actions">
            <button onClick={() => review(row.id, true)}>صحيح ✓</button>
            <button className="danger" onClick={() => review(row.id, false)}>امسح</button>
          </div>
        </div>
      ))}
      <h2>الحيط</h2>
      {wall.map(row => (
        <div className="bubble" key={row.id}>
          {row.reply}
          <small>{row.heard}</small>
          <div className="actions">
            <button className="danger" onClick={() => hide(row.id)}>خبيها</button>
          </div>
        </div>
      ))}
    </main>
  );
}
