import { afterEach, describe, expect, it, vi } from "vitest";
import { measureLine } from "./geo";
import { getDetours } from "./routing";

// A straight route running north for ~111 km, so any kmAlong has a point on it.
const line = measureLine([
	[0, 51],
	[0, 52],
]);

const stop = (i: number, kmAlong = 50) => ({ lng: 0.001 * i, lat: 51.5, kmAlong });

type Cell = { sec: number | null; m: number | null };

/**
 * Fakes OSRM /table. It reads `sources` and `destinations` from the URL and
 * builds the matrix the way OSRM does: row = position in sources, column =
 * position in destinations, each cell = cost(fromCoordIndex, toCoordIndex).
 * `k` is stations per request (the coordinate list is A's, then S's, then B's).
 */
function mockTable(cost: (from: number, to: number, k: number, coords: number[][]) => Cell) {
	const calls: { n: number; sources: number[]; destinations: number[] }[] = [];
	const fetchMock = vi.fn(async (url: string) => {
		const u = new URL(url);
		const coords = u.pathname
			.split("/")
			.pop()!
			.split(";")
			.map((c) => c.split(",").map(Number));
		const list = (key: string) => u.searchParams.get(key)!.split(";").map(Number);
		const sources = list("sources");
		const destinations = list("destinations");
		calls.push({ n: coords.length, sources, destinations });
		const k = coords.length / 3;
		const grid = (pick: (c: Cell) => number | null) =>
			sources.map((s) => destinations.map((d) => pick(cost(s, d, k, coords))));
		return {
			ok: true,
			json: async () => ({ code: "Ok", durations: grid((c) => c.sec), distances: grid((c) => c.m) }),
		};
	});
	vi.stubGlobal("fetch", fetchMock);
	return { fetchMock, calls };
}

afterEach(() => {
	vi.unstubAllGlobals();
});

describe("getDetours", () => {
	it("computes A→S + S→B − A→B for each station from the right matrix cells", () => {
		// k = 2 stations: coords are [A0 A1 S0 S1 B0 B1] = indexes 0..5.
		const secs: Record<string, number> = {
			"0,2": 540, // A0→S0
			"2,4": 480, // S0→B0
			"0,4": 180, // A0→B0
			"1,3": 400, // A1→S1
			"3,5": 420, // S1→B1
			"1,5": 150, // A1→B1
		};
		mockTable((from, to) => ({ sec: secs[`${from},${to}`] ?? 99_999, m: (secs[`${from},${to}`] ?? 99_999) * 10 }));

		return getDetours(line, [stop(0), stop(1)]).then(([a, b]) => {
			expect(a!.detourMin).toBeCloseTo(14); // (540 + 480 - 180) / 60
			expect(b!.detourMin).toBeCloseTo(11.1667); // (400 + 420 - 150) / 60
			// distance is metres → km, same formula: (5400 + 4800 - 1800) / 1000
			expect(a!.detourKm).toBeCloseTo(8.4);
		});
	});

	it("asks for A's and S's as sources and S's and B's as destinations", async () => {
		const { calls } = mockTable(() => ({ sec: 60, m: 1000 }));
		await getDetours(line, [stop(0), stop(1), stop(2)]);

		expect(calls).toHaveLength(1);
		expect(calls[0].n).toBe(9); // 3 stations × (A, S, B)
		expect(calls[0].sources).toEqual([0, 1, 2, 3, 4, 5]); // A0..A2, S0..S2
		expect(calls[0].destinations).toEqual([3, 4, 5, 6, 7, 8]); // S0..S2, B0..B2
	});

	it("returns an empty list and makes no request for no stations", async () => {
		const { fetchMock } = mockTable(() => ({ sec: 0, m: 0 }));
		expect(await getDetours(line, [])).toEqual([]);
		expect(fetchMock).not.toHaveBeenCalled();
	});

	it("sends 30 stations in one request and 31 in two", async () => {
		const { fetchMock } = mockTable(() => ({ sec: 60, m: 1000 }));
		await getDetours(line, Array.from({ length: 30 }, (_, i) => stop(i)));
		expect(fetchMock).toHaveBeenCalledTimes(1);

		fetchMock.mockClear();
		await getDetours(line, Array.from({ length: 31 }, (_, i) => stop(i)));
		expect(fetchMock).toHaveBeenCalledTimes(2);
	});

	it("keeps results in input order across chunks", async () => {
		// S→B costs lng × 100000 seconds, so station i's detour is i × 0.001 × 100000 / 60 min.
		mockTable((from, to, k, coords) =>
			from >= k && from < 2 * k && to >= 2 * k ? { sec: coords[from][0] * 100_000, m: 0 } : { sec: 0, m: 0 },
		);
		const stops = Array.from({ length: 35 }, (_, i) => stop(i));
		const result = await getDetours(line, stops);

		expect(result).toHaveLength(35);
		result.forEach((d, i) => expect(d!.detourMin).toBeCloseTo((i * 100) / 60));
	});

	it("gives null for a station OSRM could not snap (null cell)", async () => {
		mockTable((from, to, k) => (from === k + 1 && to === 2 * k + 1 ? { sec: null, m: null } : { sec: 60, m: 1000 }));
		const [first, second] = await getDetours(line, [stop(0), stop(1)]);

		expect(first).not.toBeNull();
		expect(second).toBeNull();
	});

	it("nulls only the chunk whose request failed", async () => {
		let call = 0;
		vi.stubGlobal(
			"fetch",
			vi.fn(async (url: string) => {
				if (++call === 2) throw new Error("rate limited");
				const k = new URL(url).pathname.split("/").pop()!.split(";").length / 3;
				const grid = Array.from({ length: 2 * k }, () => Array(2 * k).fill(60));
				return { ok: true, json: async () => ({ code: "Ok", durations: grid, distances: grid }) };
			}),
		);
		const result = await getDetours(line, Array.from({ length: 35 }, (_, i) => stop(i)));

		expect(result.slice(0, 30).every((d) => d !== null)).toBe(true);
		expect(result.slice(30).every((d) => d === null)).toBe(true);
	});

	it("gives null for every station when OSRM answers with an error code", async () => {
		vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ code: "TooBig" }) })));
		expect(await getDetours(line, [stop(0), stop(1)])).toEqual([null, null]);
	});
});
