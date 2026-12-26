// Getting a photo out of the app (SPEC §16.6). What leaves is the display derivative,
// which is always a JPEG.
import { buildDownloadName } from "../shared/downloadName";

export function shareName(detail, photo) {
  const name = buildDownloadName(detail);
  return name ? `${name.replace(/\.[^.]*$/, "")}.jpg` : `photo-${photo.id}.jpg`;
}

export async function prepareShare(url, name, signal) {
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new File([await r.blob()], name, { type: "image/jpeg" });
}

export function canShareFile(file) {
  return !!navigator.canShare && navigator.canShare({ files: [file] });
}

// Whether a rejected share() means sharing doesn't work here. AbortError: they closed the
// share sheet. InvalidStateError: a second tap while the first share is still open.
export const isShareBroken = (error) => !["AbortError", "InvalidStateError"].includes(error.name);
