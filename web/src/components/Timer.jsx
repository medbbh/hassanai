import { useState } from 'react';

/** The time bar and the seconds left. Give each question a new key, so the bar starts fresh. */
export default function Timer({ seconds, left, passed, over }) {
  const [startedAt] = useState(() => Math.max(0, passed));  // where the bar starts

  let timer = 'timer';
  if (left <= 3) timer = 'timer low';
  if (over) timer = 'timer over';

  return (
    <div className={timer}>
      <div className="bar" aria-hidden="true">
        <i style={{
          animationDuration: seconds + 's',
          animationDelay: -startedAt + 's',
          '--left': left / seconds,
        }} />
      </div>
      <span className="clock">{over ? '' : left}</span>
    </div>
  );
}
