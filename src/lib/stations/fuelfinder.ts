import type { FuelGrade, Station } from "../types";
import { MAX_FEED_AGE_DAYS, normalisePrice, type FeedResult } from "./retailerFeeds";

/**
 * Fuel Finder's fuel_type codes (confirmed from a live response: "E5",
 * "E10", "B7_STANDARD") mapped to the grades our app understands (FuelGrade
 * in types.ts). "B7_PREMIUM", "B10" and "HVO" aren't in this list, so
 * mapToStation() below drops them — we don't support those grades yet.
 */
const GRADE_BY_FUEL_TYPE: Record<string, FuelGrade> = {
  E10: "E10",
  E5: "E5",
  B7_STANDARD: "B7",
};

/**
 * The statutory Fuel Finder API (fuel-finder.service.gov.uk) covers every UK
 * forecourt and requires an OAuth2 client-credentials token. It complements
 * the open, key-free retailer feeds in retailerFeeds.ts, which miss Tesco,
 * Sainsbury's and BP entirely and go stale for a few other brands.
 */

/**
 * One row from the /api/v1/pfs (station metadata) endpoint. Confirmed field
 * names from a live example response. "location" is left loosely typed
 * because the docs example collapsed it (shown as "{ ... }") — we haven't
 * seen its actual contents, so field access below is defensive.
 */
interface RawPfsStation {
  node_id?: string;
  trading_name?: string;
  brand_name?: string;
  permanent_closure?: boolean;
  location?: {
    latitude?: number | string;
    longitude?: number | string;
    address_line_1?: string;
    address_line_2?: string;
    city?: string;
    postcode?: string;
  };
}

/** One row from the /api/v1/pfs/fuel-prices endpoint. */
interface RawPfsPrices {
  node_id?: string;
  fuel_prices?: { fuel_type?: string; price?: number | string; price_last_updated?: string }[];
}

// Confirmed from the "Production server" field on the API docs page for
// "Fetch all PFS fuel prices": https://www.fuel-finder.service.gov.uk/api/v1/...
const API_BASE = process.env.FUEL_FINDER_API_BASE ?? "https://www.fuel-finder.service.gov.uk/api/v1";
// Confirmed working against the live API with real credentials (200, real
// token). Note this is "generate_access_token" ("for published forecourt
// data and fuel prices" — read access), not the similarly-named
// "generate_secret_token" ("for updating fuel prices" — a retailer's token
// for submitting their own prices, the wrong one for us as a data consumer).
const TOKEN_URL = process.env.FUEL_FINDER_TOKEN_URL ?? `${API_BASE}/oauth/generate_access_token`;

// Holds the current token and when it stops being valid, so getAccessToken()
// below only makes a network call when it actually needs to.
let tokenCache: { token: string; expiresAt: number } | null = null;
// fetchPfsStations() and fetchPfsPrices() both call getAccessToken() at
// nearly the same time (they run via Promise.all in loadFuelFinderStations).
// Without this, both would see an empty tokenCache and fire two token
// requests. Sharing one in-flight promise means the second caller just
// waits for the first caller's request instead of starting its own.
let tokenInflight: Promise<string> | null = null;

/**
 * Returns a valid Fuel Finder access token, re-using the cached one from a
 * previous call until it's about to expire. Throws if FUEL_FINDER_CLIENT_ID
 * or FUEL_FINDER_CLIENT_SECRET (see .env.local.example) aren't set.
 */
async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt) return tokenCache.token;
  tokenInflight ??= requestAccessToken().finally(() => {
    tokenInflight = null;
  });
  return tokenInflight;
}

async function requestAccessToken(): Promise<string> {
  const clientId = process.env.FUEL_FINDER_CLIENT_ID;
  const clientSecret = process.env.FUEL_FINDER_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    throw new Error("FUEL_FINDER_CLIENT_ID / FUEL_FINDER_CLIENT_SECRET are not set (see .env.local.example)");
  }

  const res = await fetch(TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: clientId, client_secret: clientSecret }),
    signal: AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Fuel Finder token request failed: HTTP ${res.status}`);

  // Response is wrapped: { success, data: { access_token, expires_in, ... }, message }.
  // There's also a refresh_token (48hr) and a /oauth/regenerate_secret_token
  // endpoint, but since our access token (1hr) already outlives our 30-minute
  // station cache, we just re-run this instead of adding a refresh-token path.
  const body = (await res.json()) as { data: { access_token: string; expires_in: number } };
  // Refresh a bit early (60s margin) so we never fire a request with a token
  // that expires mid-flight.
  tokenCache = { token: body.data.access_token, expiresAt: Date.now() + (body.data.expires_in - 60) * 1000 };
  return tokenCache.token;
}

/** Highest number of pages we'll ever fetch for one source, so a bug in the
 *  "stop when empty" check can't turn into an endless loop against the API. */
const MAX_PAGES = 500;

/**
 * Fetches one batch page, treating a 404 ("no such batch") the same as an
 * empty page — confirmed live: the API doesn't return an empty 200 array
 * once batches run out, it 404s on the first batch number past the end.
 */
async function getPage<T>(path: string, batch: number): Promise<T[]> {
  const token = await getAccessToken();
  const res = await fetch(`${API_BASE}${path}?batch-number=${batch}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/json" },
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`Fuel Finder request to ${path} (batch ${batch}) failed: HTTP ${res.status}`);
  return res.json() as Promise<T[]>;
}

/**
 * The /pfs and /pfs/fuel-prices endpoints require a "batch-number" page
 * parameter (confirmed from the API docs: GET /api/v1/pfs/fuel-prices?batch-number=1).
 * This fetches batch 1, 2, 3... and stops at the first empty (or 404) page.
 */
async function getAllPages<T>(path: string): Promise<T[]> {
  const all: T[] = [];
  for (let batch = 1; batch <= MAX_PAGES; batch++) {
    const page = await getPage<T>(path, batch);
    if (page.length === 0) break;
    all.push(...page);
  }
  return all;
}

/** Station metadata for every UK forecourt, from /api/v1/pfs (confirmed:
 *  batch-number required, up to 500 forecourts per page). */
async function fetchPfsStations(): Promise<RawPfsStation[]> {
  return getAllPages<RawPfsStation>("/pfs");
}

/** Current fuel prices for every UK forecourt, from /api/v1/pfs/fuel-prices
 *  (confirmed: batch-number required, bare JSON array response). */
async function fetchPfsPrices(): Promise<RawPfsPrices[]> {
  return getAllPages<RawPfsPrices>("/pfs/fuel-prices");
}

/**
 * Combines one station from fetchPfsStations() with its matching price list
 * from fetchPfsPrices() into our Station shape (see types.ts). Returns null
 * for stations that are closed, have bad coordinates, or have no usable
 * price — same filtering rules parseFeed() applies in retailerFeeds.ts.
 *
 * Unlike the retailer feeds (one publish timestamp per whole feed), Fuel
 * Finder gives a price_last_updated per price row, and plenty of real
 * forecourts haven't reported in weeks or months (confirmed live: a station
 * 63 days stale came through before this check existed). Each price row is
 * dropped individually if it's older than MAX_FEED_AGE_DAYS, same threshold
 * retailerFeeds.ts uses, rather than trusting the station as a whole.
 */
function mapToStation(station: RawPfsStation, priceRows: RawPfsPrices["fuel_prices"], now = new Date()): Station | null {
  if (!station.node_id || station.permanent_closure) return null;

  // location's actual contents are unconfirmed (the docs example collapsed
  // it), so this reads it defensively rather than assuming the field names.
  const loc = station.location ?? {};
  const lat = Number(loc.latitude);
  const lng = Number(loc.longitude);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 49.8 || lat > 61 || lng < -8.7 || lng > 2) {
    return null;
  }

  const maxAgeMs = MAX_FEED_AGE_DAYS * 86_400_000;
  const prices: Station["prices"] = {};
  let newestUpdate = "";
  for (const row of priceRows ?? []) {
    const grade = row.fuel_type ? GRADE_BY_FUEL_TYPE[row.fuel_type] : undefined;
    if (!grade) continue;
    const p = normalisePrice(row.price);
    if (p == null) continue;
    const updated = row.price_last_updated ? Date.parse(row.price_last_updated) : NaN;
    if (!Number.isFinite(updated) || now.getTime() - updated > maxAgeMs) continue;
    prices[grade] = p;
    if (row.price_last_updated! > newestUpdate) newestUpdate = row.price_last_updated!;
  }
  if (Object.keys(prices).length === 0) return null;

  const address = [loc.address_line_1, loc.address_line_2, loc.city].filter(Boolean).join(", ");
  return {
    id: `Fuel Finder:${station.node_id}`,
    // brand_name is the chain (e.g. "Shell"); trading_name is the specific
    // site's own name (e.g. "FORECOURT 4") and is a poor fallback, but better
    // than nothing if a station has no brand_name set.
    brand: station.brand_name ?? station.trading_name ?? "Unknown",
    address,
    postcode: loc.postcode ?? "",
    lat,
    lng,
    prices,
    updatedAt: newestUpdate,
    source: "Fuel Finder",
  };
}

const CACHE_TTL_MS = 30 * 60 * 1000;
let cache: { at: number; result: FeedResult } | null = null;
let inflight: Promise<FeedResult> | null = null;

/**
 * All current Fuel Finder stations, cached for 30 minutes — same shape and
 * same caching strategy as loadRetailerFeeds() in retailerFeeds.ts, so
 * tripPlan.ts can call this one alongside that one.
 */
export async function loadFuelFinderStations(now = new Date()): Promise<FeedResult> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.result;

  inflight ??= (async (): Promise<FeedResult> => {
    try {
      const [stations, prices] = await Promise.all([fetchPfsStations(), fetchPfsPrices()]);
      const pricesByNode = new Map(prices.map((p) => [p.node_id, p.fuel_prices]));

      const mapped: Station[] = [];
      let newestOverall = "";
      for (const s of stations) {
        const station = mapToStation(s, pricesByNode.get(s.node_id), now);
        if (!station) continue;
        mapped.push(station);
        if (station.updatedAt > newestOverall) newestOverall = station.updatedAt;
      }
      return { source: "Fuel Finder", updatedAt: newestOverall || null, stations: mapped };
    } catch (err) {
      return { source: "Fuel Finder", updatedAt: null, stations: [], error: (err as Error).message };
    }
  })()
    .then((result) => {
      cache = { at: Date.now(), result };
      return result;
    })
    .finally(() => {
      inflight = null;
    });

  return inflight;
}
