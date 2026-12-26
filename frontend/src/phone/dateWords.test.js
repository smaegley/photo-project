import { dateWords } from "./dateWords";

const slide = { origin: "slide", magazine_id: 5 };

const digital = { origin: "digital" };
const stamp = "2026-11-12T09:15:00";

test.each([
  ["day, ISO date_raw", { ...digital, date_precision: "day", date_start: "2026-11-12", date_end: "2026-11-12",
            date_raw: stamp }, "12 November 2026"],
  ["first of a month (no time zone slip)", { ...digital, date_precision: "day", date_start: "1973-07-01",
            date_end: "1973-07-01", date_raw: "1973-07-01T00:00:00" }, "1 July 1973"],
  ["month", { ...digital, date_precision: "month", date_start: "1968-11-01", date_end: "1968-11-30",
              date_raw: stamp }, "November 1968"],
  ["several months", { ...digital, date_precision: "month", date_start: "1967-08-01", date_end: "1967-09-30",
              date_raw: stamp }, "August–September 1967"],
  ["season", { ...digital, date_precision: "season", date_start: "1968-06-01", date_end: "1968-08-31",
               date_raw: stamp }, "1968"],
  ["year", { ...digital, date_precision: "year", date_start: "1985-01-01", date_end: "1985-12-31",
             date_raw: stamp }, "1985"],
  ["qualified slide", { ...slide, date_precision: "approx", date_start: "1969-09-01", date_end: "1969-09-30",
             date_raw: "Sept 1969 (approx)" }, "Sept 1969 (approx)"],
  ["slide with a note on the month", { ...slide, date_precision: "month", date_start: "1972-11-01",
             date_end: "1972-11-30", date_raw: "Nov 1972 (Thanksgiving)" }, "Nov 1972 (Thanksgiving)"],
  ["scan decade", { origin: "scan", date_precision: "approx", date_start: "1980-01-01",
                    date_end: "1989-12-31", date_raw: "1980s" }, "1980s"],
  ["scan decade, nothing written", { origin: "scan", date_precision: "approx", date_start: "1980-01-01",
                    date_end: "1989-12-31", date_raw: "" }, "1980s"],
  ["slide, nothing written", { ...slide, date_precision: "month", date_start: "1968-11-01",
                    date_end: "1968-11-30", date_raw: null }, "November 1968"],
  ["written but not parsed", { ...slide, date_precision: null, date_start: null, date_end: null,
                    date_raw: "Christmas" }, "Christmas"],
  ["no date", { ...digital, date_precision: null, date_start: null, date_end: null,
                date_raw: null }, "Undated"],
])("dateWords: %s", (_, detail, want) => expect(dateWords(detail)).toBe(want));
