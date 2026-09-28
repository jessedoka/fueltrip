import { searchPlaces } from "@/lib/geocode";

export async function GET(request: Request) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return Response.json({ results: await searchPlaces(q) });
  } catch (err) {
    console.error("geocode failed", err);
    return Response.json({ results: [], error: "Place search is unavailable." }, { status: 502 });
  }
}
