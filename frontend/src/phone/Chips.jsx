import { fromDates, rangeLabel } from "./years";

const firstName = (name) => name.split(" ")[0];

// First names, except where two of the selected people share one.
export function personLabels(names) {
  const firsts = names.map(firstName);
  return names.map((name, i) =>
    firsts.filter((first) => first === firsts[i]).length > 1 ? name : firsts[i]);
}

// One line with a chip per filter; tapping a chip removes that filter. `nameOf(kind, id)`
// gives the full name of a selected person, event or place.
export default function Chips({ filters, nameOf, onToggle, onYears, onClear }) {
  const years = fromDates(filters);
  const people = filters.people.map((id) => nameOf("people", id));
  const labels = personLabels(people);
  return (
    <div className="phone-chips" role="group" aria-label="Filters">
      {filters.people.map((id, i) => (
        <Chip key={`people:${id}`} label={labels[i]} name={people[i]} onRemove={() => onToggle("people", id)} />
      ))}
      {years && <Chip label={rangeLabel(years)} onRemove={() => onYears(null)} />}
      {["events", "places"].flatMap((kind) => filters[kind].map((id) => (
        <Chip key={`${kind}:${id}`} label={nameOf(kind, id)} onRemove={() => onToggle(kind, id)} />
      )))}
      <button className="phone-chips-clear" onClick={onClear}>Clear</button>
    </div>
  );
}

function Chip({ label, name = label, onRemove }) {
  return (
    <button className="phone-chip" onClick={onRemove} aria-label={`Remove filter: ${name}`}>
      <span>
        <b>{label}</b>
        <svg width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor"
             strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M1 1l8 8M9 1L1 9" />
        </svg>
      </span>
    </button>
  );
}
