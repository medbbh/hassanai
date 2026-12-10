import { useEffect, useState } from 'react';
import { db, ensureVisitor } from '../supabase.js';
import { useChannel, useInterval, useReload } from '../hooks.js';
import Ranking from './Ranking.jsx';

/** The ranking of everyone, all the time: each player's best score in one game. Each game has its own table. */
export default function BestPlayers({ table = 'best_players', limit = 1000, showCount = false }) {
  const [rows, setRows] = useState(null);
  const [total, setTotal] = useState(0);
  const [meId, setMeId] = useState(null);
  const [problem, setProblem] = useState('');

  const reload = useReload(async () => {
    const id = await ensureVisitor();
    const { data, count, error } = await db.from(table).select('user_id, name, score', { count: 'exact' })
      .order('score', { ascending: false }).order('played_at').limit(limit);
    if (error) {
      setProblem(error.message);
      return;
    }
    setProblem('');
    setMeId(id);
    setTotal(count);
    setRows(data);
  });

  function load() {
    reload().catch(error => setProblem(error.message));
  }
  useEffect(load, []);
  // Realtime tells when a score changes; the timer covers a missed message
  useChannel(db, 'ranking ' + table, client => client.channel('ranking ' + table)
    .on('postgres_changes', { event: '*', schema: 'public', table }, load)
    .subscribe(), meId !== null);
  useInterval(load, 15000);

  return (
    <section>
      <h2>أحسن اللاعبين</h2>
      {showCount && <p className="big-count">{total} لاعب</p>}
      {rows && rows.length === 0 && <p className="muted">مازال ما لعب حد</p>}
      {rows && <Ranking players={rows} meId={meId} />}
      <p className="muted">{problem}</p>
    </section>
  );
}
