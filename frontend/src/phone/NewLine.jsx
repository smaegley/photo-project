// The line under the top bar that says what is new (SPEC §16.7). The whole line is
// the button; `showing` is true while the grid holds only the new photos.
export default function NewLine({ count, showing, onToggle }) {
  if (!count) return null;
  const n = count.toLocaleString();
  return (
    <button className="phone-new" onClick={onToggle}>
      {showing ? `Showing ${n} new` : `${n} new since your last visit`}
      {" · "}
      <b>{showing ? "Show all" : "Show"}</b>
    </button>
  );
}
