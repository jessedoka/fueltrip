import type { LngLat } from "./types";

const EARTH_RADIUS_KM = 6371.0088;
const toRad = (deg: number) => (deg * Math.PI) / 180;

export function haversineKm(a: LngLat, b: LngLat): number {
	const dLat = toRad(b[1] - a[1]);
	const dLng = toRad(b[0] - a[0]);
	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(a[1])) * Math.cos(toRad(b[1])) * Math.sin(dLng / 2) ** 2;
	return 2 * EARTH_RADIUS_KM * Math.asin(Math.sqrt(h));
}

/** A route line with cumulative distance and time at every vertex. */
export interface MeasuredLine {
	coords: LngLat[];
	cumKm: number[];
	cumMin: number[];
}

export function measureLine(coords: LngLat[], segmentMin?: number[]): MeasuredLine {
	const cumKm = [0];
	const cumMin = [0];
	for (let i = 1; i < coords.length; i++) {
		cumKm.push(cumKm[i - 1] + haversineKm(coords[i - 1], coords[i]));
		cumMin.push(cumMin[i - 1] + (segmentMin?.[i - 1] ?? 0));
	}
	return { coords, cumKm, cumMin };
}

export interface Projection {
	kmAlong: number;
	minAlong: number;
	offRouteKm: number;
}

/**
 * Nearest point on the line to `p`. Uses a local equirectangular projection per
 * segment, which is accurate to well under 1% at corridor scales (a few km).
 */
export function projectOntoLine(line: MeasuredLine, p: LngLat): Projection {
	const { coords, cumKm, cumMin } = line;
	const kx = 111.32 * Math.cos(toRad(p[1]));
	const ky = 110.574;
	let best: Projection = { kmAlong: 0, minAlong: 0, offRouteKm: Infinity };

	for (let i = 1; i < coords.length; i++) {
		const ax = (coords[i - 1][0] - p[0]) * kx;
		const ay = (coords[i - 1][1] - p[1]) * ky;
		const bx = (coords[i][0] - p[0]) * kx;
		const by = (coords[i][1] - p[1]) * ky;
		const dx = bx - ax;
		const dy = by - ay;
		const len2 = dx * dx + dy * dy;
		const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
		const cx = ax + t * dx;
		const cy = ay + t * dy;
		const d = Math.sqrt(cx * cx + cy * cy);
		if (d < best.offRouteKm) {
			const segKm = cumKm[i] - cumKm[i - 1];
			const segMin = cumMin[i] - cumMin[i - 1];
			best = {
				kmAlong: cumKm[i - 1] + t * segKm,
				minAlong: cumMin[i - 1] + t * segMin,
				offRouteKm: d,
			};
		}
	}
	return best;
}

/** Minutes after departure at which the route reaches `km`. */
export function minutesAt(line: MeasuredLine, km: number): number {
	const { cumKm, cumMin } = line;
	if (km <= 0) return 0;
	const last = cumKm.length - 1;
	if (km >= cumKm[last]) return cumMin[last];
	let lo = 0;
	let hi = last;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (cumKm[mid] <= km) lo = mid;
		else hi = mid;
	}
	const span = cumKm[hi] - cumKm[lo];
	const t = span === 0 ? 0 : (km - cumKm[lo]) / span;
	return cumMin[lo] + t * (cumMin[hi] - cumMin[lo]);
}

/** Douglas-Peucker simplification; tolerance in km. Used to slim lines sent to the browser. */
export function simplifyLine(coords: LngLat[], toleranceKm: number): LngLat[] {
	if (coords.length < 3) return coords;
	const keep = new Uint8Array(coords.length);
	keep[0] = keep[coords.length - 1] = 1;
	const stack: [number, number][] = [[0, coords.length - 1]];
	const kx = 111.32 * Math.cos(toRad(coords[0][1]));
	const ky = 110.574;

	while (stack.length) {
		const [first, last] = stack.pop()!;
		const [ax, ay] = [coords[first][0] * kx, coords[first][1] * ky];
		const [bx, by] = [coords[last][0] * kx, coords[last][1] * ky];
		const dx = bx - ax;
		const dy = by - ay;
		const len2 = dx * dx + dy * dy;
		let maxD = 0;
		let index = -1;
		for (let i = first + 1; i < last; i++) {
			const px = coords[i][0] * kx;
			const py = coords[i][1] * ky;
			const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2));
			const d = Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
			if (d > maxD) {
				maxD = d;
				index = i;
			}
		}
		if (index !== -1 && maxD > toleranceKm) {
			keep[index] = 1;
			stack.push([first, index], [index, last]);
		}
	}
	return coords.filter((_, i) => keep[i]);
}

export function pointAt(line: MeasuredLine, km: number): LngLat {
	const { coords, cumKm } = line;
	const last = cumKm.length - 1;
	if (km <= 0) return coords[0];
	if (km >= cumKm[last]) return coords[last];
	let lo = 0, hi = last;
	while (hi - lo > 1) {
		const mid = (lo + hi) >> 1;
		if (cumKm[mid] <= km) lo = mid; else hi = mid;
	}
	const span = cumKm[hi] - cumKm[lo];
	const t = span === 0 ? 0 : (km - cumKm[lo]) / span;
	return [
		coords[lo][0] + t * (coords[hi][0] - coords[lo][0]),
		coords[lo][1] + t * (coords[hi][1] - coords[lo][1]),
	];
}

export function bbox(coords: LngLat[], padKm = 0): [number, number, number, number] {
	let minLng = Infinity;
	let minLat = Infinity;
	let maxLng = -Infinity;
	let maxLat = -Infinity;
	for (const [lng, lat] of coords) {
		if (lng < minLng) minLng = lng;
		if (lat < minLat) minLat = lat;
		if (lng > maxLng) maxLng = lng;
		if (lat > maxLat) maxLat = lat;
	}
	const padLat = padKm / 110.574;
	const padLng = padKm / (111.32 * Math.cos(toRad((minLat + maxLat) / 2)));
	return [minLng - padLng, minLat - padLat, maxLng + padLng, maxLat + padLat];
}
