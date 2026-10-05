import { measureLine, pointAt, type MeasuredLine } from "./geo";
import type { LngLat, Place } from "./types";

/**
 * Road routing via OSRM. Defaults to the public demo server, which is fine for
 * development but rate limited and has no SLA. Point OSRM_URL at a self-hosted
 * instance (or swap for GraphHopper / Valhalla) before launch.
 */
const OSRM_URL = process.env.OSRM_URL || "https://router.project-osrm.org";

interface OsrmTable {
	code: string;
	durations?: (number | null)[][];
	distances?: (number | null)[][];
}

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

export interface Detour {
	detourMin: number;
	detourKm: number;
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
			distanceKm: line.cumKm[line.cumKm.length - 1],
			driveMin: r.duration / 60,
		};
	});
}

const TABLE_CHUNK = 30;

/** One result per input stop, in order. null where OSRM couldn't work it out. */
export async function getDetours( line: MeasuredLine, stops: { lng: number; lat: number; kmAlong: number }[], ): Promise<(Detour | null)[]> {
	const chunks: (typeof stops)[] = [];
	for (let i = 0; i < stops.length; i += TABLE_CHUNK) chunks.push(stops.slice(i, i + TABLE_CHUNK));

	const results = await Promise.all(
		chunks.map((chunk) => detourChunk(line, chunk).catch(() => chunk.map(() => null))),
	);
	return results.flat();
}

async function detourChunk( line: MeasuredLine, stops: { lng: number; lat: number; kmAlong: number }[], ): Promise<(Detour | null)[]> {
	const k = stops.length;

	const points: LngLat[] = [
		...stops.map((s) => pointAt(line, s.kmAlong - 2.5)),   // A0..A(k-1)
		...stops.map((s): LngLat => [s.lng, s.lat]),           // S0..S(k-1)
		...stops.map((s) => pointAt(line, s.kmAlong + 2.5)),   // B0..B(k-1)
	];
	
	const coords = points.map(([lng, lat]) => `${lng},${lat}`).join(";");
	const range = (from: number, to: number) =>
		Array.from({ length: to - from }, (_, i) => from + i).join(";");

	const url =
		`${OSRM_URL}/table/v1/driving/${coords}` +
		`?sources=${range(0, 2 * k)}&destinations=${range(k, 3 * k)}&annotations=duration,distance`;
	const res = await fetch(url, { signal: AbortSignal.timeout(20_000), cache: "no-store" });
	const body = (await res.json()) as OsrmTable;
	if (body.code !== "Ok" || !body.durations || !body.distances) throw new Error(`Table failed: ${body.code}`);
	const { durations, distances } = body;

	return stops.map((_, i) => {
		// row = source index, column = destination index minus k
		const sec = [durations[i][i], durations[k + i][k + i], durations[i][k + i]];   // A→S, S→B, A→B
		const m = [distances[i][i], distances[k + i][k + i], distances[i][k + i]];
		if ([...sec, ...m].some((v) => v == null)) return null;
		return {
			detourMin: (sec[0]! + sec[1]! - sec[2]!) / 60,
			detourKm: (m[0]! + m[1]! - m[2]!) / 1000,
		};
	});
}




