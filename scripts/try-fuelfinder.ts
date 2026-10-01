import { readFileSync } from "node:fs";

/**
 * One-off manual check: calls the real Fuel Finder API using the credentials
 * in .env, and prints what came back. Not a test (no assertions) — just a
 * way to see with your own eyes whether the credentials and URLs are right.
 * Run with: npx tsx scripts/try-fuelfinder.ts
 */

// .env is gitignored and holds real secrets. Next.js loads it automatically
// for the app, but this script runs standalone, so it loads it by hand.
for (const line of readFileSync(new URL("../.env", import.meta.url), "utf8").split("\n")) {
  const match = line.match(/^([A-Z_]+)=(.*)$/);
  if (match) process.env[match[1]] = match[2];
}

async function main() {
  const { loadFuelFinderStations } = await import("../src/lib/stations/fuelfinder");
  const result = await loadFuelFinderStations();

  console.log("source:", result.source);
  console.log("updatedAt:", result.updatedAt);
  console.log("stations found:", result.stations.length);
  if (result.error) console.log("error:", result.error);
  console.log("first 3 stations:", JSON.stringify(result.stations.slice(0, 3), null, 2));
}

main();
