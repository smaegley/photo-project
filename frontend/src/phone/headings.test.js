import { expect, test } from "vitest";
import { headingFor, groupByHeading } from "./headings";

const p = (o) => ({ origin: "digital", magazine_id: null, date_precision: "day", ...o });

test.each([
  [p({ sort_date: "2026-11-12" }), "November 2026"],
  [p({ sort_date: "1985-01-01", date_precision: "year" }), "1985"],
  [p({ sort_date: "1968-06-01", date_precision: "season" }), "1968"],
  [p({ sort_date: "1980-01-01", date_precision: "approx", origin: "scan" }), "1980s"],
  [p({ sort_date: "1971-01-01", date_precision: "approx", origin: "slide" }), "1971"],
  [p({ sort_date: "1962-09-01", date_precision: "year", origin: "slide", magazine_id: 4 }), "September 1962"],
  [p({ sort_date: null, date_precision: null }), "Undated"],
  [p({ sort_date: "2004-12-12", date_precision: null }), "December 2004"],
])("headingFor %#", (photo, want) => expect(headingFor(photo)).toBe(want));

test("groups consecutive runs and keeps start indexes", () => {
  const g = groupByHeading([
    p({ sort_date: "2026-11-12" }),
    p({ sort_date: "2026-11-02" }),
    p({ sort_date: "2026-10-30" }),
  ]);
  expect(g.map((x) => [x.heading, x.photos.length, x.start]))
    .toEqual([["November 2026", 2, 0], ["October 2026", 1, 2]]);
});
