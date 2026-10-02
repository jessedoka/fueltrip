import { beforeEach, describe, expect, it, vi } from "vitest";
import { measureLine } from "./geo";
import { getDetours } from "./routing";
import { stationsAlongRoute } from "./tripPlan";
import type { FuelGrade, Station } from "./types";

// stationsAlongRoute only needs getDetours from routing; replace it so no test touches the network.
vi.mock("./routing", () => ({ getDetours: vi.fn(), getRoutes: vi.fn() }));
const getDetoursMock = vi.mocked(getDetours);

// A straight route running north along lng 0 for ~111 km (lat 51 → 52).
const line = measureLine([
	[0, 51],
	[0, 52],
]);
const route = { id: "r0", line, distanceKm: line.cumKm[1], driveMin: 90 };
const E10: FuelGrade[] = ["E10"];

/** lng 0.01 is ~0.7 km east of the route at this latitude, comfortably inside the 2.5 km corridor. */
function station(id: string, lat: number, lng = 0.01, prices: Station["prices"] = { E10: 140 }): Station {
	return { id, brand: "Test", address: "", postcode: "", lat, lng, prices, updatedAt: "2026-10-01T12:00:00Z", source: "test" };
}

/** Make getDetours answer with `minutesByLat[lat]` minutes (and 9 km) for each stop, or null if it isn't listed. */
function realDetours(minutesByLat: Record<number, number>) {
	getDetoursMock.mockImplementation(async (_line, stops) =>
		stops.map((s) => (s.lat in minutesByLat ? { detourMin: minutesByLat[s.lat], detourKm: 9 } : null)),
	);
}

beforeEach(() => {
	getDetoursMock.mockReset();
	getDetoursMock.mockImplementation(async (_line, stops) => stops.map(() => null));
});

describe("stationsAlongRoute", () => {
	it("replaces the ruler guess with the real detour from getDetours", async () => {
		realDetours({ 51.5: 12 });
		const [only] = await stationsAlongRoute(route, [station("a", 51.5)], E10);

		expect(only.candidate.detourMin).toBe(12);
		expect(only.candidate.detourKm).toBe(9);
	});

	it("drops stations whose real detour is over 15 minutes, and keeps exactly 15", async () => {
		realDetours({ 51.2: 16, 51.5: 15, 51.8: 4 });
		const result = await stationsAlongRoute(
			route,
			[station("slow", 51.2), station("edge", 51.5), station("fast", 51.8)],
			E10,
		);

		expect(result.map((c) => c.station.id)).toEqual(["edge", "fast"]);
	});

	it("keeps the ruler guess when getDetours has no answer for a station", async () => {
		// default mock returns null for everything
		const [only] = await stationsAlongRoute(route, [station("a", 51.5)], E10);

		// ~0.7 km off route: (0.7 × 2 × 1.3 + 0.3) km at 40 km/h is about 3 minutes
		expect(only.candidate.detourMin).toBeGreaterThan(2);
		expect(only.candidate.detourMin).toBeLessThan(5);
	});

	it("only asks getDetours about the shortlist: the 3 best per 5 km bin", async () => {
		// five stations in the same bin, same detour, different prices
		const stations = [144, 140, 143, 141, 142].map((p, i) => station(`p${p}`, 51.5 + i * 0.0001, 0.01, { E10: p }));
		const result = await stationsAlongRoute(route, stations, E10);

		expect(getDetoursMock.mock.calls[0][1]).toHaveLength(3);
		expect(result.map((c) => c.station.id).sort()).toEqual(["p140", "p141", "p142"]);
	});

	it("never sends off-corridor stations or ones without the right fuel to getDetours", async () => {
		await stationsAlongRoute(
			route,
			[
				station("ok", 51.5),
				station("far", 51.5, 0.1), // ~7 km east, outside the 2.5 km corridor
				station("diesel-only", 51.6, 0.01, { B7: 150 }),
			],
			E10,
		);

		const sent = getDetoursMock.mock.calls[0][1];
		expect(sent).toHaveLength(1);
		expect(sent[0].lat).toBe(51.5);
	});

	it("passes each stop's position along the route to getDetours", async () => {
		await stationsAlongRoute(route, [station("mid", 51.5)], E10);

		const [stop] = getDetoursMock.mock.calls[0][1];
		expect(stop.kmAlong).toBeCloseTo(route.distanceKm / 2, 0);
	});

	it("returns stations in route order", async () => {
		realDetours({ 51.8: 3, 51.2: 3, 51.5: 3 });
		const result = await stationsAlongRoute(
			route,
			[station("north", 51.8), station("south", 51.2), station("mid", 51.5)],
			E10,
		);

		expect(result.map((c) => c.station.id)).toEqual(["south", "mid", "north"]);
	});

	it("returns nothing when no station is near the route", async () => {
		expect(await stationsAlongRoute(route, [station("far", 51.5, 0.5)], E10)).toEqual([]);
	});
});
