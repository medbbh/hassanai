// Hassan's face. React escapes all text, so nothing typed by a visitor can inject HTML.
export default function Face({ talking, thinking }) {
  let state = 'face';
  if (thinking) state = 'face thinking';
  if (talking) state = 'face talking';
  return (
    <div className={state} aria-hidden="true">
      <span className="eye" />
      <span className="eye" />
    </div>
  );
}
