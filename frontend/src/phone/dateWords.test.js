import { dateWords } from "./dateWords";

const slide = { origin: "slide", magazine_id: 5 };

test.each([
  ["day", { origin: "digital", date_precision: "day", date_start: "2026-11-12", date_end: "2026-11-12",
            date_raw: "2026-11-12T09:15:00" }, "12 November 2026"],
  ["first of a month (no time zone slip)", { ...slide, date_precision: "day", date_start: "1973-07-01",
            date_end: "1973-07-01", date_raw: "July 1 1973" }, "1 July 1973"],
  ["month", { ...slide, date_precision: "month", date_start: "1968-11-01", date_end: "1968-11-30",
              date_raw: "Nov 1968" }, "November 1968"],
  ["several months", { ...slide, date_precision: "month", date_start: "1967-08-01", date_end: "1967-09-30",
              date_raw: "1967 (Aug–Sep)" }, "August–September 1967"],
  ["season", { ...slide, date_precision: "season", date_start: "1968-06-01", date_end: "1968-08-31",
               date_raw: "Summer 1968" }, "Summer 1968"],
  ["season across a new year", { ...slide, date_precision: "season", date_start: "1970-12-01",
               date_end: "1971-02-28", date_raw: "Winter 1970-71" }, "Winter 1970-71"],
  ["season that date_raw doesn't name", { ...slide, date_precision: "season", date_start: "1968-06-01",
               date_end: "1968-08-31", date_raw: "Roll 5" }, "1968"],
  ["year", { origin: "digital", date_precision: "year", date_start: "1985-01-01", date_end: "1985-12-31",
             date_raw: "1985" }, "1985"],
  ["approx scan", { origin: "scan", date_precision: "approx", date_start: "1980-01-01",
                    date_end: "1989-12-31", date_raw: "1980s" }, "1980s"],
  ["approx slide", { ...slide, date_precision: "approx", date_start: "1969-01-01", date_end: "1970-12-31",
                     date_raw: "c. 1969-1970" }, "c. 1969-1970"],
  ["no date", { origin: "digital", date_precision: null, date_start: null, date_end: null,
                date_raw: null }, "Undated"],
])("dateWords: %s", (_, detail, want) => expect(dateWords(detail)).toBe(want));
