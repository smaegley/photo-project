// The year chips of the filter sheet. A selection is { from, to } in whole years, or
// null; a chip is the same with a label.
const FIRST_YEAR_CHIP = 1990; // before this, one chip per decade

const decadeOf = (year) => Math.floor(year / 10) * 10;

export function yearChips(min, max) {
  const groups = [];
  const earlier = [];
  for (let decade = decadeOf(max); decade >= decadeOf(min); decade -= 10) {
    if (decade < FIRST_YEAR_CHIP) {
      earlier.push({ label: `${decade}s`, from: decade, to: decade + 9 });
      continue;
    }
    const chips = [];
    for (let year = Math.min(decade + 9, max); year >= Math.max(decade, min); year--) {
      chips.push({ label: String(year), from: year, to: year });
    }
    groups.push({ decade: `${decade}s`, chips });
  }
  if (earlier.length) groups.push({ decade: "Earlier", chips: earlier });
  return groups;
}

const isDecadeChip = ({ from, to }) => to < FIRST_YEAR_CHIP && from % 10 === 0 && to === from + 9;

// Whether the selection is a single chip rather than a range between two.
export const isChip = (sel) => sel.from === sel.to || isDecadeChip(sel);

export function tapChip(sel, { from, to }) {
  if (!sel) return { from, to };
  if (from === sel.from || to === sel.to) return null;
  if (!isChip(sel)) return { from, to };
  return { from: Math.min(sel.from, from), to: Math.max(sel.to, to) };
}

export function rangeLabel(sel) {
  if (sel.from === sel.to) return String(sel.from);
  return isDecadeChip(sel) ? `${sel.from}s` : `${sel.from}–${sel.to}`;
}

export const toDates = (sel) => ({
  dateStart: sel && `${sel.from}-01-01`,
  dateEnd: sel && `${sel.to}-12-31`,
});

export const fromDates = ({ dateStart, dateEnd }) =>
  dateStart ? { from: Number(dateStart.slice(0, 4)), to: Number(dateEnd.slice(0, 4)) } : null;
