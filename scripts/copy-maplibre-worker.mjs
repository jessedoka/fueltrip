// MapLibre v6 runs map rendering in a module web worker that it loads by URL.
// Next doesn't bundle that worker, so we serve the prebuilt files from /public.
import { cpSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dist = dirname(require.resolve("maplibre-gl/package.json")) + "/dist";
const out = join(import.meta.dirname, "..", "public", "maplibre");

mkdirSync(out, { recursive: true });
for (const file of ["maplibre-gl-worker.mjs", "maplibre-gl-shared.mjs"]) {
  cpSync(join(dist, file), join(out, file));
}
console.log("Copied MapLibre worker to public/maplibre");
