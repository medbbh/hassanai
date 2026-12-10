import { useEffect, useState } from 'react';
import { PHOTO_GAME, useSoloGame } from '../useSoloGame.js';
import PhotoQuestion from '../components/PhotoQuestion.jsx';
import BestPlayers from '../components/BestPlayers.jsx';

// the player's phone: their own game, and this game's ranking
export default function PhotoGame() {
  const { view, problem, left, passed, call } = useSoloGame(PHOTO_GAME);
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState(false);
  const [busy, setBusy] = useState(false);

  const me = view ? view.me : null;
  const game = view ? view.game : null;
  const playing = !!(game && (game.phase === 'question' || game.phase === 'reveal'));
  const usedName = view ? view.name : null;  // from the proverb game

  useEffect(() => {
    if (usedName) setName(usedName);
  }, [usedName]);

  async function run(functionName, values) {
    setBusy(true);
    const done = await call(functionName, values);
    setBusy(false);
    return done;
  }

  async function join(event) {
    event.preventDefault();
    const done = await run('photo_join', { player_name: name });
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
        {playing && <button className="quiet small" disabled={busy} onClick={() => run('photo_quit')}>اخرج</button>}
      </div>
      {/* during a question the room is for the photo and the answer */}
      {!playing && <h1>حليلك ذ اسمو</h1>}
      {asksName && (
        <form className="stack" onSubmit={join}>
          <input value={name} onChange={event => setName(event.target.value)} maxLength={20}
            placeholder="اسمك" autoComplete="off" required />
          <button disabled={busy}>ادخل</button>
        </form>
      )}
      {playing && (
        <PhotoQuestion key={game.round + ' ' + game.path} me={me} game={game} left={left} passed={passed} call={call} />
      )}
      {me && !playing && !renaming && (
        <>
          {game.phase === 'over' && <p className="note">تمت اللعبة · {game.score} نقطة</p>}
          <button className="next-step" disabled={busy} onClick={() => run('photo_start')}>
            {game.phase === 'over' ? 'لعبة جديدة' : 'ابدا اللعبة'}
          </button>
          <p><button className="link" onClick={rename}>بدل اسمك</button></p>
          <BestPlayers table="photo_players" />
        </>
      )}
      <p className="muted">{problem}</p>
    </main>
  );
}
