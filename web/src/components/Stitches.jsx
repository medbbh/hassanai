/** One stitch for each question of the game. */
export default function Stitches({ round, rounds }) {
  return (
    <div className="stitches" aria-hidden="true">
      {Array.from({ length: rounds }, (unused, index) => {
        let stitch = '';
        if (index + 1 < round) stitch = 'done';
        if (index + 1 === round) stitch = 'now';
        return <i key={index} className={stitch} />;
      })}
    </div>
  );
}
