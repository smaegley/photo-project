import { fromDates, isChip, rangeLabel, tapChip, toDates, yearChips } from "./years";

const year = (y) => ({ label: String(y), from: y, to: y });
const decade = (y) => ({ label: `${y}s`, from: y, to: y + 9 });
const sel = (from, to = from) => ({ from, to });

describe("yearChips", () => {
  const groups = yearChips(1941, 2026);

  test("newest decade first, newest year first, nothing after the last year", () => {
    expect(groups.map((g) => g.decade)).toEqual(["2020s", "2010s", "2000s", "1990s", "Earlier"]);
    expect(groups[0].chips.map((c) => c.label))
      .toEqual(["2026", "2025", "2024", "2023", "2022", "2021", "2020"]);
    expect(groups[0].chips[0]).toEqual(year(2026));
    expect(groups[3].chips.at(-1)).toEqual(year(1990));
  });
  test("whole decades before 1990, in one row", () =>
    expect(groups.at(-1).chips).toEqual([1980, 1970, 1960, 1950, 1940].map(decade)));
  test("nothing before the first year", () =>
    expect(yearChips(1998, 2001)).toEqual([
      { decade: "2000s", chips: [year(2001), year(2000)] },
      { decade: "1990s", chips: [year(1999), year(1998)] },
    ]));
  test("an archive that ends before 1990 has only the Earlier row", () =>
    expect(yearChips(1962, 1976)).toEqual([{ decade: "Earlier", chips: [decade(1970), decade(1960)] }]));
});

describe("tapChip", () => {
  test("nothing selected: the chip's span", () => {
    expect(tapChip(null, year(2015))).toEqual(sel(2015));
    expect(tapChip(null, decade(1980))).toEqual(sel(1980, 1989));
  });
  test("a second chip makes a range, in either order", () => {
    expect(tapChip(sel(2015), year(2018))).toEqual(sel(2015, 2018));
    expect(tapChip(sel(2018), year(2015))).toEqual(sel(2015, 2018));
  });
  test("a range can join decade and year chips", () => {
    expect(tapChip(sel(1980, 1989), year(1995))).toEqual(sel(1980, 1995));
    expect(tapChip(sel(1995), decade(1980))).toEqual(sel(1980, 1995));
    expect(tapChip(sel(1980, 1989), decade(1960))).toEqual(sel(1960, 1989));
  });
  test("tapping the only chip, or either end of a range, clears", () => {
    expect(tapChip(sel(2015), year(2015))).toBeNull();
    expect(tapChip(sel(1980, 1989), decade(1980))).toBeNull();
    expect(tapChip(sel(2015, 2018), year(2015))).toBeNull();
    expect(tapChip(sel(2015, 2018), year(2018))).toBeNull();
    expect(tapChip(sel(1960, 1989), decade(1960))).toBeNull();
    expect(tapChip(sel(1960, 1989), decade(1980))).toBeNull();
  });
  test("a range selected: any other chip starts over", () => {
    expect(tapChip(sel(2015, 2018), year(2016))).toEqual(sel(2016));
    expect(tapChip(sel(2015, 2018), year(2020))).toEqual(sel(2020));
    expect(tapChip(sel(1960, 1989), decade(1970))).toEqual(sel(1970, 1979));
    // ten single years are a range, not a decade chip
    expect(tapChip(sel(1990, 1999), year(2005))).toEqual(sel(2005));
  });
});

test("isChip: one year, or one decade before 1990", () => {
  expect([sel(2018), sel(1980, 1989)].map(isChip)).toEqual([true, true]);
  expect([sel(2015, 2018), sel(1990, 1999), sel(1970, 1989)].map(isChip)).toEqual([false, false, false]);
});

test("rangeLabel", () => {
  expect(rangeLabel(sel(2018))).toBe("2018");
  expect(rangeLabel(sel(2015, 2018))).toBe("2015–2018");
  expect(rangeLabel(sel(1980, 1989))).toBe("1980s");
  expect(rangeLabel(sel(1980, 1995))).toBe("1980–1995");
  expect(rangeLabel(sel(1960, 1989))).toBe("1960–1989");
});

test("toDates and back", () => {
  const dates = { dateStart: "2015-01-01", dateEnd: "2018-12-31" };
  expect(toDates(sel(2015, 2018))).toEqual(dates);
  expect(fromDates(dates)).toEqual(sel(2015, 2018));
  expect(toDates(null)).toEqual({ dateStart: null, dateEnd: null });
  expect(fromDates(toDates(null))).toBeNull();
});
