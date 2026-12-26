// Getting a photo out of the app (SPEC §16.6). What leaves is the display derivative,
// which is always a JPEG.
import { buildDownloadName } from "../shared/downloadName";

export function shareName(detail, photo) {
  const name = buildDownloadName(detail);
  return name ? `${name.replace(/\.[^.]*$/, "")}.jpg` : `photo-${photo.id}.jpg`;
}

export async function prepareShare(url, name) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return new File([await r.blob()], name, { type: "image/jpeg" });
}

export function canShareFile(file) {
  return !!navigator.canShare && navigator.canShare({ files: [file] });
}
