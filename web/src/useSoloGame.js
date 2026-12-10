import { useEffect, useRef, useState } from 'react';
import { db, ensureVisitor } from './supabase.js';
import { useInterval } from './hooks.js';

const REVEAL_SECONDS = 5;  // how long the right answer stays

// the database functions of each game
export const PROVERB_GAME = { view: 'game_view', timeUp: 'time_up', next: 'next_question' };
export const PHOTO_GAME = { view: 'photo_view', timeUp: 'photo_time_up', next: 'photo_next' };

/** The player's own game. Every database function answers with what the player may see now. */
export function useSoloGame(functions = PROVERB_GAME) {
  const [view, setView] = useState(null);    // { me, game, name, receivedAt }
  const [problem, setProblem] = useState('');
  const [, setNow] = useState(0);
  const busy = useRef(false);
  const lastTry = useRef(0);

  /** Runs one database function. Says false if it failed. */
  async function call(functionName, values) {
    busy.current = true;
    const { data, error } = await db.rpc(functionName, values);
    busy.current = false;
    if (error) {
      setProblem(error.message);
      return false;
    }
    setProblem('');
    setView({ me: data.me, game: data.game, name: data.name, receivedAt: Date.now() });
    return true;
  }

  useEffect(() => {
    ensureVisitor().then(() => call(functions.view)).catch(error => setProblem(error.message));
  }, []);

  const game = view ? view.game : null;
  let sinceReceived = 0;
  let passed = 0;  // seconds since this question was asked
  let left = 0;
  if (view) sinceReceived = (Date.now() - view.receivedAt) / 1000;
  if (game && game.phase === 'question') {
    passed = game.passed + sinceReceived;
    left = Math.max(0, Math.ceil(game.seconds - passed));
  }

  // moves on by itself: when the time is over, and after the answer was shown
  useInterval(() => {
    if (!game || (game.phase !== 'question' && game.phase !== 'reveal')) return;
    setNow(Date.now());  // redraws the countdown
    if (busy.current || Date.now() - lastTry.current < 1000) return;
    if (game.phase === 'question' && passed >= game.seconds) {
      lastTry.current = Date.now();
      call(functions.timeUp, { round_number: game.round });
    }
    if (game.phase === 'reveal' && sinceReceived >= REVEAL_SECONDS) {
      lastTry.current = Date.now();
      call(functions.next, { round_number: game.round });
    }
  }, 250);

  return { view, problem, left, passed, call };
}
