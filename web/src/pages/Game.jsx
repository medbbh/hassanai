import { useState } from 'react';
import { useSoloGame } from '../useSoloGame.js';
import Question from '../components/Question.jsx';
import BestPlayers from '../components/BestPlayers.jsx';

// the player's phone: their own game, and the ranking of everyone
export default function Game() {
  const { view, problem, left, passed, call } = useSoloGame();
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);

  const me = view ? view.me : null;
  const game = view ? view.game : null;
  const playing = !!(game && (game.phase === 'question' || game.phase === 'reveal'));

  async function run(functionName, values) {
    setBusy(true);
    const done = await call(functionName, values);
    setBusy(false);
    return done;
  }

  async function join(event) {
    event.preventDefault();
    const done = await run('join_game', { player_name: name });
    if (done) setRenaming(false);
  }

  function rename() {
    setName(me.name);
    setRenaming(true);
  }

  const asksName = !!view && (!me || renaming);

  return (
    <main className="page narrow center">
      <div className="top">
        <a className="back" href="#/">الرئيسية</a>
        {playing && <button className="quiet small" disabled={busy} onClick={() => run('quit_game')}>اخرج</button>}
      </div>
      {/* during a question the room is for the proverb and its answers */}
      {!playing && <h1>لعبة الأمثال</h1>}
      {asksName && (
        <form className="stack" onSubmit={join}>
          <input value={name} onChange={event => setName(event.target.value)} maxLength={20}
            placeholder="اسمك" autoComplete="off" required />
          <button disabled={busy}>ادخل</button>
        </form>
      )}
      {playing && (
        <Question key={game.round + ' ' + game.beginning} me={me} game={game} left={left} passed={passed} call={call} />
      )}
      {me && !playing && !renaming && (
        <>
          {game.phase === 'over' && <p className="note">تمت اللعبة · {game.score} نقطة</p>}
          <button className="next-step" disabled={busy} onClick={() => run('start_game')}>
            {game.phase === 'over' ? 'لعبة جديدة' : 'ابدا اللعبة'}
          </button>
          <p><button className="link" onClick={rename}>بدل اسمك</button></p>
          <BestPlayers />
        </>
      )}
      <p className="muted">{problem}</p>
    </main>
  );
}
