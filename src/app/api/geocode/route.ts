import { searchPlaces } from "@/lib/geocode";
import { allow, clientIp } from "@/lib/rateLimit";

export async function GET(request: Request) {
	if (!allow(`geocode:${clientIp(request)}`, 60, 60_000)) {
		return Response.json({ results: [], error: "Slow down." }, { status: 429, headers: { "retry-after": "60" } });
	}
	const q = new URL(request.url).searchParams.get("q") ?? "";
	try {
		return Response.json({ results: await searchPlaces(q) });
	} catch (err) {
		console.error("geocode failed", err);
		return Response.json({ results: [], error: "Place search is unavailable." }, { status: 502 });
	}
}
