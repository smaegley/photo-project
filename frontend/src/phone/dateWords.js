import { MONTHS } from "./headings";

const SEASON_AND_YEAR = /(spring|summer|fall|autumn|winter).*\d{4}/i;

// A photo's date in words.
export function dateWords({ origin, date_start, date_end, date_precision, date_raw }) {
  // Slides and scans show the date as it was written down, qualifiers and all, as
  // desktop does. A digital photo's date_raw is a timestamp.
  if ((origin === "slide" || origin === "scan") && date_raw) return date_raw;
  if (!date_start) return "Undated";
  // Split the string: new Date("YYYY-MM-DD") can be the day before, west of Greenwich.
  const [year, month, day] = date_start.split("-");
  const monthName = MONTHS[Number(month) - 1];

  if (date_precision === "day") return `${Number(day)} ${monthName} ${year}`;
  if (date_precision === "month") {
    const [endYear, endMonth] = (date_end || date_start).split("-");
    return endYear === year && endMonth !== month
      ? `${monthName}–${MONTHS[Number(endMonth) - 1]} ${year}`
      : `${monthName} ${year}`;
  }
  if (date_precision === "season" && SEASON_AND_YEAR.test(date_raw)) return date_raw;
  if (date_precision === "approx") {
    // Scans are only dated to the decade; slides say how approximate ("c. 1970").
    return origin === "scan" ? `${year.slice(0, 3)}0s` : date_raw || year;
  }
  return year;
}
