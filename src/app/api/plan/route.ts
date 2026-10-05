import { allow, clientIp } from "@/lib/rateLimit";
import { planTrip } from "@/lib/tripPlan";
import type { PlanRequest, Place, Preference, Vehicle } from "@/lib/types";

const PREFERENCES: Preference[] = ["cheapest", "balanced", "fastest"];

export async function POST(request: Request) {
	if (!allow(`plan:${clientIp(request)}`, 10, 60_000)) {
		return Response.json(
			{ error: "Too many plans, try again in a minute." },
			{ status: 429, headers: { "retry-after": "60" } },
		);
	}

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return Response.json({ error: "Body must be JSON." }, { status: 400 });
	}

	const parsed = parsePlanRequest(body);
	if (typeof parsed === "string") return Response.json({ error: parsed }, { status: 400 });

	try {
		return Response.json(await planTrip(parsed));
	} catch (err) {
		console.error("plan failed", err);
		return Response.json({ error: (err as Error).message || "Planning failed." }, { status: 502 });
	}
}

function parsePlanRequest(input: unknown): PlanRequest | string {
	if (!input || typeof input !== "object") return "Missing request body.";
	const b = input as Record<string, unknown>;

	const from = parsePlace(b.from);
	const to = parsePlace(b.to);
	if (!from || !to) return "Pick a start and a destination.";

	const v = (b.vehicle ?? {}) as Record<string, unknown>;
	const vehicle: Vehicle = {
		name: String(v.name ?? "My car"),
		fuel: v.fuel === "diesel" ? "diesel" : "petrol",
		tankLitres: Number(v.tankLitres),
		mpg: Number(v.mpg),
	};
	if (!(vehicle.tankLitres >= 10 && vehicle.tankLitres <= 200)) return "Tank size should be 10–200 litres.";
	if (!(vehicle.mpg >= 5 && vehicle.mpg <= 150)) return "Fuel economy should be 5–150 mpg.";

	const startFuelPct = Number(b.startFuelPct);
	const arrivalFuelPct = Number(b.arrivalFuelPct);
	if (!(startFuelPct > 0 && startFuelPct <= 100)) return "Fuel at departure should be 1–100%.";
	if (!(arrivalFuelPct >= 0 && arrivalFuelPct < 100)) return "Fuel at arrival should be 0–99%.";

	const preference = PREFERENCES.includes(b.preference as Preference) ? (b.preference as Preference) : "balanced";
	const departAt = typeof b.departAt === "string" && !Number.isNaN(Date.parse(b.departAt)) ? b.departAt : undefined;

	return { from, to, vehicle, startFuelPct, arrivalFuelPct, preference, departAt };
}

function parsePlace(input: unknown): Place | null {
	if (!input || typeof input !== "object") return null;
	const p = input as Record<string, unknown>;
	const lat = Number(p.lat);
	const lng = Number(p.lng);
	if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
	return { label: String(p.label ?? ""), lat, lng };
}
