import type { Place } from "./types";

/**
 * UK postcodes resolve through postcodes.io (free, exact). Everything else goes to
 * Photon, an OpenStreetMap geocoder, biased to Great Britain. Both are public
 * services; add caching or self-host before real traffic.
 */

const FULL_POSTCODE = /\b([A-Z]{1,2}\d[A-Z\d]?)\s*(\d[A-Z]{2})\b/i;
const PARTIAL_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?(\s*\d[A-Z]?)?$/i;
const UA = { "user-agent": "FuelTrip/0.1 (route fuel planner)" };

interface PostcodeResult {
  postcode: string;
  latitude: number | null;
  longitude: number | null;
  admin_district?: string | null;
  admin_ward?: string | null;
}

export async function searchPlaces(query: string, limit = 6): Promise<Place[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const full = q.match(FULL_POSTCODE);
  if (full) {
    const postcode = `${full[1]} ${full[2]}`.toUpperCase();
    const hit = await lookupPostcode(postcode);
    if (hit) {
      // Keep any extra text the user typed ("SM1 2SY Tate Road") in the label.
      const rest = q.replace(full[0], "").trim().replace(/^,\s*/, "");
      return [{ ...hit, label: rest ? `${postcode} ${rest}` : hit.label }];
    }
  }

  if (PARTIAL_POSTCODE.test(q)) {
    const partial = await postcodeAutocomplete(q, limit);
    if (partial.length) return partial;
  }

  return photon(q, limit);
}

async function lookupPostcode(postcode: string): Promise<Place | null> {
  const res = await fetch(`https://api.postcodes.io/postcodes/${encodeURIComponent(postcode)}`, {
    headers: UA,
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return null;
  const { result } = (await res.json()) as { result: PostcodeResult };
  return toPlace(result);
}

async function postcodeAutocomplete(q: string, limit: number): Promise<Place[]> {
  const res = await fetch(
    `https://api.postcodes.io/postcodes/${encodeURIComponent(q)}/autocomplete?limit=${limit}`,
    { headers: UA, signal: AbortSignal.timeout(8_000) },
  );
  if (!res.ok) return [];
  const { result } = (await res.json()) as { result: string[] | null };
  if (!result?.length) return [];

  const bulk = await fetch("https://api.postcodes.io/postcodes", {
    method: "POST",
    headers: { ...UA, "content-type": "application/json" },
    body: JSON.stringify({ postcodes: result }),
    signal: AbortSignal.timeout(8_000),
  });
  if (!bulk.ok) return [];
  const { result: rows } = (await bulk.json()) as { result: { result: PostcodeResult | null }[] };
  return rows.flatMap((r) => (r.result ? [toPlace(r.result)].filter((p): p is Place => !!p) : []));
}

function toPlace(r: PostcodeResult): Place | null {
  if (r.latitude == null || r.longitude == null) return null;
  const area = [r.admin_ward, r.admin_district].filter(Boolean).join(", ");
  return { label: area ? `${r.postcode}, ${area}` : r.postcode, lat: r.latitude, lng: r.longitude };
}

interface PhotonFeature {
  geometry: { coordinates: [number, number] };
  properties: {
    name?: string;
    housenumber?: string;
    street?: string;
    city?: string;
    district?: string;
    county?: string;
    postcode?: string;
  };
}

async function photon(q: string, limit: number): Promise<Place[]> {
  const params = new URLSearchParams({
    q,
    limit: String(limit),
    lang: "en",
    lat: "53.5",
    lon: "-1.8",
    bbox: "-8.7,49.8,2,61",
  });
  const res = await fetch(`https://photon.komoot.io/api/?${params}`, {
    headers: UA,
    signal: AbortSignal.timeout(8_000),
  });
  if (!res.ok) return [];
  const { features } = (await res.json()) as { features: PhotonFeature[] };
  const seen = new Set<string>();
  return features.flatMap((f) => {
    const p = f.properties;
    const street = [p.housenumber, p.street].filter(Boolean).join(" ");
    const parts = [p.name, street !== p.name ? street : undefined, p.city ?? p.district ?? p.county, p.postcode];
    const label = parts.filter(Boolean).join(", ");
    if (!label || seen.has(label)) return [];
    seen.add(label);
    const [lng, lat] = f.geometry.coordinates;
    return [{ label, lat, lng }];
  });
}
