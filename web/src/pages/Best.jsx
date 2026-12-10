import BestPlayers from '../components/BestPlayers.jsx';

// the ranking alone, for a phone or any screen
export default function Best() {
  return (
    <main className="page narrow center">
      <a className="back" href="#/game">اللعبة</a>
      <BestPlayers />
    </main>
  );
}
