// Fails if the phone app's bundle pulls in the desktop app. Run after `npm run build`.
import { readFileSync, statSync } from "node:fs";

const PHONE = "src/phone/PhoneApp.jsx";
// App\.jsx is anchored to the file name: PhoneApp.jsx is allowed.
const BANNED = /components\/|maplibre|(^|\/)App\.jsx/;

const dist = new URL("../dist/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, dist), "utf8"));
const manifest = read(".vite/manifest.json");
const modules = read(".vite/modules.json");

const entry = Object.keys(manifest).find((key) => manifest[key].src === PHONE);
if (!entry) {
  console.error(`check-bundles: FAIL — no chunk for ${PHONE} (is it still lazy-imported?)`);
  process.exit(1);
}

// Everything the phone entry loads: static imports only, transitively.
const reached = new Set([entry]);
for (const key of reached) for (const next of manifest[key].imports ?? []) reached.add(next);

const offenders = [];
let bytes = 0;
for (const key of reached) {
  const { file, src } = manifest[key];
  bytes += statSync(new URL(file, dist)).size;
  for (const name of new Set([src, ...modules[file]])) {
    if (name && BANNED.test(name)) offenders.push(`${name}  (in ${file})`);
  }
}

console.log(`check-bundles: phone JS ${(bytes / 1024).toFixed(1)} kB in ${reached.size} chunk(s)`);
if (offenders.length) {
  console.error(`check-bundles: FAIL — the phone app reaches desktop code:\n  ${offenders.join("\n  ")}`);
  process.exit(1);
}
console.log("check-bundles: OK");
