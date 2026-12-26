// The file name a downloaded photo gets, from its detail record (null: let the
// server's name stand).
export function buildDownloadName(d) {
  // Scans/digital keep their original exported filename (SPEC §12.8).
  if (d?.origin && d.origin !== "slide") return d.original_filename || null;
  if (!d?.magazine_id) return null;
  const mag   = String(d.magazine_id).padStart(2, "0");
  const slide = String(d.slide_in_mag ?? 0).padStart(2, "0");
  let name = `Mag${mag}_Slide${slide}`;
  const m = d.notes?.match(/Card:\s*['"](.+?)['"]/);
  if (m) {
    const slug = m[1].replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").substring(0, 40);
    if (slug) name += `_${slug}`;
  }
  return `${name}.jpg`;
}
