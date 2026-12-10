/** Players ordered by score. Equal scores share a place. */
export default function Ranking({ players, meId, limit }) {
  const shown = limit ? players.slice(0, limit) : players;
  return (
    <ol className="scores">
      {shown.map(player => (
        <li key={player.user_id} className={player.user_id === meId ? 'me' : ''}>
          <span>{placeOf(players, player)}. {player.name}</span>
          <span>{player.score}</span>
        </li>
      ))}
    </ol>
  );
}

export function placeOf(players, player) {
  return players.filter(other => other.score > player.score).length + 1;
}
