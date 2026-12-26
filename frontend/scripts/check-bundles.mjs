// Fails if either interface's bundle pulls in the other's code. Part of `npm run build`.
import { readFileSync, statSync } from "node:fs";

// `banned` is matched against the source modules in every chunk the entry loads.
const SIDES = [
  // App\.jsx is anchored to the file name: PhoneApp.jsx is allowed.
  { name: "phone", entry: "src/phone/PhoneApp.jsx", banned: /components\/|maplibre|(^|\/)App\.jsx|(^|\/)styles\.css/ },
  { name: "desktop", entry: "src/App.jsx", banned: /(^|\/)src\/phone\// },
];

const dist = new URL("../dist/", import.meta.url);
const read = (name) => JSON.parse(readFileSync(new URL(name, dist), "utf8"));
const manifest = read(".vite/manifest.json");
const modules = read(".vite/modules.json");

function check({ name, entry: source, banned }) {
  // By its modules: the manifest gives no `src` for a chunk that other chunks import from.
  const entry = Object.keys(manifest).find((key) => modules[manifest[key].file]?.includes(source));
  if (!entry) {
    console.error(`check-bundles: FAIL — no chunk for ${source} (is it still lazy-imported?)`);
    return false;
  }

  // Everything the entry loads: static imports only, transitively.
  const reached = new Set([entry]);
  for (const key of reached) for (const next of manifest[key].imports ?? []) reached.add(next);

  const offenders = [];
  let bytes = 0;
  for (const key of reached) {
    const { file, src } = manifest[key];
    bytes += statSync(new URL(file, dist)).size;
    for (const module of new Set([src, ...modules[file]])) {
      if (module && banned.test(module)) offenders.push(`${module}  (in ${file})`);
    }
  }

  console.log(`check-bundles: ${name} JS ${(bytes / 1024).toFixed(1)} kB in ${reached.size} chunk(s)`);
  if (offenders.length) {
    console.error(`check-bundles: FAIL — the ${name} app reaches the other side's code:\n  ${offenders.join("\n  ")}`);
  }
  return !offenders.length;
}

const results = SIDES.map(check); // both, so one run reports everything
if (results.includes(false)) process.exit(1);
console.log("check-bundles: OK");
