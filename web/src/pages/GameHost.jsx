import QrCode from '../components/QrCode.jsx';
import BestPlayers from '../components/BestPlayers.jsx';

// the big screen: the QR code to join, and the ranking as it changes. No sign-in.
export default function GameHost({ title = 'لعبة الأمثال', path = '/game', table = 'best_players' }) {
  return (
    <main className="page screen center">
      <h1>{title}</h1>
      <div className="walls">
        <section>
          <QrCode path={path} />
          <p className="muted">اضغط «ابدا اللعبة» ف تلفونك</p>
        </section>
        <BestPlayers table={table} limit={10} showCount />
      </div>
    </main>
  );
}

export function PhotoHost() {
  return <GameHost title="حليلك ذ اسمو" path="/photo" table="photo_players" />;
}
