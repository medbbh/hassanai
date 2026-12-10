import { useEffect, useState } from 'react';
import Stitches from './Stitches.jsx';
import Timer from './Timer.jsx';
import { photoUrl } from '../supabase.js';

const TRIES = 3;
const TRIES_LEFT = { 3: 'عندك 3 محاولات', 2: 'باگيلك محاولتين', 1: 'باگيلك محاولة وحدة' };

/** While the keyboard is open the page is only as tall as what the phone still shows above it.
    This tells the stylesheet that height (--shown) and when the keyboard is up (.typing on the page),
    so the photo shrinks and the extra lines go away: the photo and the box are both in sight.
    The keyboard is up when the answer box has the focus AND the visible height is much smaller than
    the tallest it was: closing the keyboard with the phone's own button keeps the focus, so the focus alone is no sign. */
function useKeyboardRoom() {
  useEffect(() => {
    const root = document.documentElement;
    const view = window.visualViewport;
    let tallest = 0;
    let width = 0;

    function update() {
      const height = view ? view.height : window.innerHeight;
      const across = view ? view.width : window.innerWidth;
      if (across !== width) {  // the phone was turned around: measure again
        width = across;
        tallest = 0;
      }
      tallest = Math.max(tallest, height, window.innerHeight);
      root.style.setProperty('--shown', height + 'px');
      const inBox = document.activeElement && document.activeElement.tagName === 'INPUT';
      root.classList.toggle('typing', !!inBox && height < tallest - 120);
    }

    update();
    if (view) view.addEventListener('resize', update);
    window.addEventListener('resize', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      if (view) view.removeEventListener('resize', update);
      window.removeEventListener('resize', update);
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      root.classList.remove('typing');
      root.style.removeProperty('--shown');
    };
  }, []);
}

/** One photo on a player's phone. PhotoGame.jsx gives each photo a new key, so it starts fresh. */
export default function PhotoQuestion({ me, game, left, passed, call }) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const reveal = game.phase === 'reveal';
  useKeyboardRoom();

  async function send(event) {
    event.preventDefault();
    if (sending || !text.trim()) return;
    setSending(true);
    const sent = await call('photo_answer', { round_number: game.round, answer: text });
    setSending(false);
    if (sent) setText('');
  }

  let note = 'تم الوقت';
  let tone = 'note bad';
  if (reveal && game.solved) {
    note = 'صحيح ✓ +' + game.points;
    tone = 'note good';
  } else if (reveal && game.wrong.length === TRIES) {
    note = 'غالط ✗';
  }

  return (
    <div className="question">
      <p className="muted meta">{me.name} · {game.score} نقطة · {game.round} / {game.rounds}</p>
      <Stitches round={game.round} rounds={game.rounds} />

      <div className="photo-card">
        {game.path && <img src={photoUrl(game.path)} alt="التصويرة" />}
      </div>

      <Timer seconds={game.seconds} left={left} passed={passed} over={reveal} />

      {!reveal && (
        <form className="answer" onSubmit={send}>
          {/* stays enabled while sending, so the phone keyboard does not close */}
          <input value={text} onChange={event => setText(event.target.value)} maxLength={40}
            placeholder="اسمها بالحسانية" aria-label="اسمها بالحسانية" autoComplete="off" autoCorrect="off"
            enterKeyHint="send" />
          <button disabled={sending || left === 0}>جاوب</button>
        </form>
      )}
      {!reveal && <p className="muted tries">{TRIES_LEFT[TRIES - game.wrong.length]}</p>}

      <ul className="misses" aria-live="polite">
        {game.wrong.map(word => <li key={word}>{word}</li>)}
      </ul>

      <div aria-live="polite">
        {reveal && (
          <>
            <p className={tone}>{note}</p>
            <p className="the-answer">{game.answer}</p>
            {game.credit && (
              <p className="credit" dir="ltr">
                Photo: {game.source
                  ? <a href={game.source} target="_blank" rel="noreferrer">{game.credit}</a>
                  : game.credit}
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}
