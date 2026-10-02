import { bbox, minutesAt, projectOntoLine, simplifyLine } from "./geo";
import { planStops, type Candidate } from "./planner";
import { getRoutes, getDetours, type RoadRoute } from "./routing";
import { loadFuelFinderStations } from "./stations/fuelfinder";
import { freshStations, loadRetailerFeeds } from "./stations/retailerFeeds";
import type {
	FuelGrade,
	PlanRequest,
	PlanResponse,
	PlannedStop,
	Preference,
	RouteOption,
	Station,
	TripPlan,
} from "./types";
import { gradesFor, litresPerKm, RESERVE_PCT } from "./vehicles";

/** How far off the route we'll look for a station. */
const CORRIDOR_KM = 2.5;
/** Straight-line distance understates road distance; this is a rough correction. */
const ROAD_FACTOR = 1.3;
const DETOUR_SPEED_KMH = 40;
/** Keep the best few stations per stretch of road so the planner stays fast. */
const BIN_KM = 5;
const PER_BIN = 3;
const MAX_DETOUR_MIN = 15; 

/** What a minute of the driver's time is worth for each preference, in pence. */
export const PENCE_PER_MIN: Record<Preference, number> = {
	cheapest: 3,
	balanced: 20,
	fastest: 300,
};

interface CorridorStation {
	station: Station;
	grade: FuelGrade;
	candidate: Candidate;
}

export async function planTrip(req: PlanRequest): Promise<PlanResponse> {
	const [routes, retailerFeeds, fuelFinderFeed] = await Promise.all([
		getRoutes(req.from, req.to),
		loadRetailerFeeds(),
		loadFuelFinderStations(),
	]);
	const feeds = [...retailerFeeds, fuelFinderFeed];
	const stations = freshStations(feeds);
	const warnings: string[] = [];

	if (stations.length === 0) warnings.push("Live fuel prices are unavailable right now, so no stops can be planned.");
	if (req.startFuelPct <= RESERVE_PCT) {
		warnings.push(`You're starting at ${req.startFuelPct}%, below the ${RESERVE_PCT}% reserve. Refuel soon.`);
	}

	const options = await Promise.all(routes.map((route) => planRoute(route, stations, req)));
	const vot = PENCE_PER_MIN[req.preference];
	const score = (r: RouteOption) =>
		r.plan.feasible ? r.plan.fuelCostPence + vot * r.plan.durationMin : Infinity;
	const recommended = options.reduce((best, r) => (score(r) < score(best) ? r : best), options[0]);

	const priceFreshness = feeds
		.filter((f) => f.stations.length && !f.stale && f.updatedAt)
		.map((f) => ({ source: f.source, updatedAt: f.updatedAt!, stations: f.stations.length }));

	return {
		routes: options,
		recommendedId: recommended.id,
		departAt: req.departAt ?? new Date().toISOString(),
		priceFreshness,
		warnings,
	};
}

async function planRoute(route: RoadRoute, stations: Station[], req: PlanRequest): Promise<RouteOption> {
	const { vehicle } = req;
	const lPerKm = litresPerKm(vehicle.mpg);
	const tankL = vehicle.tankLitres;
	const corridor = await stationsAlongRoute(route, stations, gradesFor(vehicle.fuel));

	const result = planStops({
		routeKm: route.distanceKm,
		tankL,
		lPerKm,
		startL: (tankL * req.startFuelPct) / 100,
		arrivalL: (tankL * req.arrivalFuelPct) / 100,
		reserveL: (tankL * RESERVE_PCT) / 100,
		candidates: corridor.map((c) => c.candidate),
		pencePerMin: PENCE_PER_MIN[req.preference],
	});

	const byId = new Map(corridor.map((c) => [c.candidate.id, c]));
	const pct = (litres: number) => (litres / tankL) * 100;

	let elapsedStopMin = 0;
	const stops: PlannedStop[] = result.stops.map((s) => {
		const { station, grade } = byId.get(s.candidate.id)!;
		const etaMin = minutesAt(route.line, s.candidate.kmAlong) + elapsedStopMin + s.candidate.detourMin / 2;
		elapsedStopMin += s.stopMin;
		return {
			station,
			grade,
			pricePpl: s.candidate.pricePpl,
			kmAlong: s.candidate.kmAlong,
			etaMin,
			detourMin: s.candidate.detourMin,
			arriveFuelPct: pct(s.arriveL),
			departFuelPct: pct(s.departL),
			litres: s.buyL,
			costPence: s.costPence,
			stopMin: s.stopMin,
		};
	});

	const startPct = req.startFuelPct;
	const plan: TripPlan = {
		feasible: result.feasible,
		reason: result.reason,
		stops,
		distanceKm: route.distanceKm,
		durationMin: route.driveMin + result.extraMin,
		fuelCostPence: result.costPence,
		litresBought: stops.reduce((sum, s) => sum + s.litres, 0),
		litresUsed: result.feasible ? result.litresUsed : route.distanceKm * lPerKm,
		arrivalFuelPct: result.feasible ? pct(result.arriveDestL) : startPct - pct(route.distanceKm * lPerKm),
		profile: result.feasible
			? [
				{ km: 0, pct: startPct },
				...stops.flatMap((s) => [
					{ km: s.kmAlong, pct: s.arriveFuelPct },
					{ km: s.kmAlong, pct: s.departFuelPct },
				]),
				{ km: route.distanceKm, pct: pct(result.arriveDestL) },
			]
			: [],
	};

	return {
		id: route.id,
		geometry: simplifyLine(route.line.coords, 0.015),
		distanceKm: route.distanceKm,
		driveMin: route.driveMin,
		plan,
		candidateCount: corridor.length,
	};
}

export async function stationsAlongRoute( route: RoadRoute, stations: Station[], grades: FuelGrade[], ): Promise<CorridorStation[]> {
	const [minLng, minLat, maxLng, maxLat] = bbox(route.line.coords, CORRIDOR_KM);
	const bins = new Map<number, CorridorStation[]>();

	for (const station of stations) {
		if (station.lng < minLng || station.lng > maxLng || station.lat < minLat || station.lat > maxLat) continue;
		const grade = grades.find((g) => station.prices[g] != null);
		if (!grade) continue;

		const proj = projectOntoLine(route.line, [station.lng, station.lat]);
		if (proj.offRouteKm > CORRIDOR_KM) continue;

		// In, out, and a little for the forecourt itself.
		const detourKm = proj.offRouteKm * 2 * ROAD_FACTOR + 0.3;
		const item: CorridorStation = {
			station,
			grade,
			candidate: {
				id: station.id,
				kmAlong: proj.kmAlong,
				detourKm,
				detourMin: (detourKm / DETOUR_SPEED_KMH) * 60,
				pricePpl: station.prices[grade]!,
			},
		};
		const bin = Math.floor(proj.kmAlong / BIN_KM);
		const list = bins.get(bin) ?? [];
		list.push(item);
		bins.set(bin, list);
	}

	const rank = (c: CorridorStation) => c.candidate.pricePpl + c.candidate.detourMin * 2;
	const shortlist = [...bins.values()].flatMap((list) => list.sort((a, b) => rank(a) - rank(b)).slice(0, PER_BIN));

	// Swap the ruler guess for real road numbers. If OSRM fails, keep the guess.
	const real = await getDetours(
		route.line,
		shortlist.map((c) => ({ lng: c.station.lng, lat: c.station.lat, kmAlong: c.candidate.kmAlong })),
	);
	return shortlist
		.map((c, i) => {
			if (real[i]) Object.assign(c.candidate, real[i]);   // sets detourMin and detourKm
			return c;
		})
		.filter((c) => c.candidate.detourMin <= MAX_DETOUR_MIN)
		.sort((a, b) => a.candidate.kmAlong - b.candidate.kmAlong);
}
