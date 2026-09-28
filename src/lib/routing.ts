import { measureLine, type MeasuredLine } from "./geo";
import type { LngLat, Place } from "./types";

/**
 * Road routing via OSRM. Defaults to the public demo server, which is fine for
 * development but rate limited and has no SLA. Point OSRM_URL at a self-hosted
 * instance (or swap for GraphHopper / Valhalla) before launch.
 */
const OSRM_URL = process.env.OSRM_URL ?? "https://router.project-osrm.org";

export interface RoadRoute {
  id: string;
  line: MeasuredLine;
  distanceKm: number;
  driveMin: number;
}

interface OsrmResponse {
  code: string;
  message?: string;
  routes?: {
    distance: number;
    duration: number;
    geometry: { coordinates: LngLat[] };
    legs: { annotation?: { duration?: number[] } }[];
  }[];
}

export async function getRoutes(from: Place, to: Place, alternatives = 3): Promise<RoadRoute[]> {
  const coords = `${from.lng},${from.lat};${to.lng},${to.lat}`;
  const url =
    `${OSRM_URL}/route/v1/driving/${coords}` +
    `?overview=full&geometries=geojson&annotations=duration&alternatives=${alternatives}`;

  const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
  const body = (await res.json()) as OsrmResponse;
  if (body.code !== "Ok" || !body.routes?.length) {
    throw new Error(body.code === "NoRoute" ? "No drivable route between those places." : `Routing failed: ${body.message ?? body.code}`);
  }

  return body.routes.map((r, i) => {
    const segmentMin = r.legs.flatMap((leg) => leg.annotation?.duration ?? []).map((s) => s / 60);
    const line = measureLine(r.geometry.coordinates, segmentMin);
    return {
      id: `r${i}`,
      line,
      // Use the measured line so distances along it and the total always agree.
      distanceKm: line.cumKm[line.cumKm.length - 1],
      driveMin: r.duration / 60,
    };
  });
}
