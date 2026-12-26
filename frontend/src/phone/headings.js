// Grid headings for the phone timeline (SPEC §16). A heading says only as much
// as the photo's date is actually known.

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"];

export function headingFor({ sort_date, date_precision, origin, magazine_id }) {
  if (!sort_date) return "Undated";
  // Split the string: new Date("YYYY-MM-DD") is UTC midnight, which is the
  // previous day (and maybe month) west of Greenwich.
  const [year, month] = sort_date.split("-");
  const monthYear = `${MONTHS[Number(month) - 1]} ${year}`;
  // A slide roll stays together under its start month, which is its sort_date.
  if (magazine_id) return monthYear;
  if (date_precision === "year" || date_precision === "season") return year;
  if (date_precision === "approx") {
    // Scans are only dated to the decade.
    return origin === "scan" ? `${year.slice(0, 3)}0s` : year;
  }
  return monthYear;
}

// Consecutive runs only: the input is already in timeline order, and `start`
// lets the grid map a tile back to its index in that list.
export function groupByHeading(photos) {
  const groups = [];
  photos.forEach((photo, i) => {
    const heading = headingFor(photo);
    const last = groups[groups.length - 1];
    if (last && last.heading === heading) last.photos.push(photo);
    else groups.push({ heading, photos: [photo], start: i });
  });
  return groups;
}
