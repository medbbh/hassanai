import { useState } from 'react';
import Stitches from './Stitches.jsx';
import Timer from './Timer.jsx';

/** One question on a player's phone. Game.jsx gives each proverb a new key, so it starts fresh. */
export default function Question({ me, game, left, passed, call }) {
  const [tapped, setTapped] = useState(null);                 // lights up at once, before the database answers
  const reveal = game.phase === 'reveal';

  // my choice, 1 to 4. At the reveal only the database counts.
  let picked = game.choice;
  if (!picked && !reveal) picked = tapped;

  async function pick(number) {
    setTapped(number);
    const sent = await call('answer_game', { round_number: game.round, picked: number });
    if (!sent) setTapped(null);
  }

  // the gap in the proverb: my pick while waiting, the right ending at the reveal
  let gap = 'blank';
  let ending = '';
  if (!reveal && picked) {
    gap = 'blank mine';
    ending = game.options[picked - 1];
  }
  if (reveal) {
    gap = 'blank right';
    ending = game.options[game.correct - 1];
  }

  let note = '';
  let tone = 'note';
  if (reveal) {
    if (!game.choice) {
      note = 'ما جاوبت';
    } else if (game.points > 0) {
      note = 'صحيح ✓ +' + game.points;
      tone = 'note good';
    } else {
      note = 'غالط ✗';
      tone = 'note bad';
    }
  }

  function look(number) {
    if (reveal && game.correct === number) return 'choice right';
    if (reveal && picked === number) return 'choice wrong';
    if (reveal) return 'choice faded';
    if (picked === number) return 'choice mine';
    if (picked) return 'choice faded';
    return 'choice';
  }

  return (
    <div className="question">
      <p className="muted">{me.name} · {game.score} نقطة · {game.round} / {game.rounds}</p>
      <Stitches round={game.round} rounds={game.rounds} />

      <div className="proverb-card">
        <div className="beginning">{game.beginning}</div>
        <div className={gap}><span key={gap + ending}>{ending}</span></div>
      </div>

      <Timer seconds={game.seconds} left={left} passed={passed} over={reveal} />

      <div className="choices">
        {game.options.map((option, index) => (
          <button key={option} className={look(index + 1)} style={{ animationDelay: index * 40 + 'ms' }}
            disabled={reveal || !!picked || left === 0}
            onClick={() => pick(index + 1)}>
            {option}
          </button>
        ))}
      </div>

      <div className="result" aria-live="polite">
        <p className={tone}>{note}</p>
        {reveal && <p className="muted">{game.meaning}</p>}
      </div>
    </div>
  );
}
