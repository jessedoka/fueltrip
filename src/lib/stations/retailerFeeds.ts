import type { FuelGrade, Station } from "../types";

/**
 * UK retailers' open fuel-price JSON feeds, set up under the CMA's interim
 * open data scheme. They share one format and need no API key. They cover a few
 * thousand forecourts. The statutory Fuel Finder API covers every UK forecourt
 * and should replace these once we have credentials.
 */
export const RETAILER_FEEDS: { source: string; url: string }[] = [
  { source: "Asda", url: "https://storelocator.asda.com/fuel_prices_data.json" },
  { source: "Esso", url: "https://fuelprices.esso.co.uk/latestdata.json" },
  { source: "JET", url: "https://jetlocal.co.uk/fuel_prices_data.json" },
  { source: "Moto", url: "https://moto-way.com/fuel-price/fuel_prices.json" },
  { source: "Motor Fuel Group", url: "https://fuel.motorfuelgroup.com/fuel_prices_data.json" },
  { source: "Rontec", url: "https://www.rontec-servicestations.co.uk/fuel-prices/data/fuel_prices_data.json" },
  { source: "Applegreen", url: "https://applegreenstores.com/fuel-prices/data.json" },
  { source: "SGN", url: "https://www.sgnretail.uk/files/data/SGN_daily_fuel_prices.json" },
  { source: "Shell", url: "https://www.shell.co.uk/fuel-prices-data.html" },
  { source: "Morrisons", url: "https://www.morrisons.com/fuel-prices/fuel.json" },
];

/** Feeds older than this are ignored rather than shown with misleading prices. */
export const MAX_FEED_AGE_DAYS = 7;

const GRADES: FuelGrade[] = ["E10", "E5", "B7", "SDV"];

export interface RawFeed {
  last_updated?: string;
  stations?: RawStation[];
}

interface RawStation {
  site_id?: string;
  brand?: string;
  address?: string;
  postcode?: string;
  location?: { latitude?: number | string; longitude?: number | string };
  prices?: Record<string, number | string>;
}

export interface FeedResult {
  source: string;
  updatedAt: string | null;
  stations: Station[];
  error?: string;
  stale?: boolean;
}

/** Feeds publish "dd/mm/yyyy hh:mm:ss" in UK local time (GMT or BST). */
export function parseFeedDate(value: string | undefined): Date | null {
  const m = value?.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:\s+(\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const [, dd, mm, yyyy, hh = "0", mi = "0", ss = "0"] = m;
  const asUtc = Date.UTC(+yyyy, +mm - 1, +dd, +hh, +mi, +ss);
  if (Number.isNaN(asUtc)) return null;
  return new Date(asUtc - londonOffsetMs(new Date(asUtc)));
}

function londonOffsetMs(at: Date): number {
  const name = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", timeZoneName: "shortOffset" })
    .formatToParts(at)
    .find((p) => p.type === "timeZoneName")?.value;
  const hours = Number(name?.match(/GMT([+-]\d+)/)?.[1] ?? 0);
  return hours * 3_600_000;
}

/** Pence per litre. Some feeds have historically published pounds (1.459). */
export function normalisePrice(value: number | string | undefined): number | null {
  const n = typeof value === "string" ? parseFloat(value) : value;
  if (n == null || !Number.isFinite(n) || n <= 0) return null;
  const ppl = n < 10 ? n * 100 : n;
  return ppl >= 80 && ppl <= 400 ? Math.round(ppl * 10) / 10 : null;
}

export function parseFeed(source: string, raw: RawFeed, now = new Date()): FeedResult {
  const updated = parseFeedDate(raw.last_updated);
  const updatedAt = updated?.toISOString() ?? null;
  const stale = !updated || now.getTime() - updated.getTime() > MAX_FEED_AGE_DAYS * 86_400_000;

  const stations: Station[] = [];
  for (const s of raw.stations ?? []) {
    const lat = Number(s.location?.latitude);
    const lng = Number(s.location?.longitude);
    // Rough UK + NI bounding box; also drops Gibraltar and bad coordinates.
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || lat < 49.8 || lat > 61 || lng < -8.7 || lng > 2) {
      continue;
    }
    const prices: Station["prices"] = {};
    for (const g of GRADES) {
      const p = normalisePrice(s.prices?.[g]);
      if (p != null) prices[g] = p;
    }
    if (Object.keys(prices).length === 0 || !s.site_id) continue;
    stations.push({
      id: `${source}:${s.site_id}`,
      brand: titleCase(s.brand ?? source),
      address: s.address ?? "",
      postcode: s.postcode ?? "",
      lat,
      lng,
      prices,
      updatedAt: updatedAt ?? "",
      source,
    });
  }
  return { source, updatedAt, stations, stale };
}

function titleCase(s: string): string {
  // "ESSO" -> "Esso", but leave mixed-case brands like "BP" / "JET" / "Asda" alone.
  if (s.length <= 3 || s !== s.toUpperCase()) return s;
  return s.charAt(0) + s.slice(1).toLowerCase();
}

async function fetchFeed(source: string, url: string): Promise<FeedResult> {
  try {
    const res = await fetch(url, {
      headers: { "user-agent": "FuelTrip/0.1 (route fuel planner)", accept: "application/json" },
      signal: AbortSignal.timeout(12_000),
      cache: "no-store",
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return parseFeed(source, (await res.json()) as RawFeed);
  } catch (err) {
    return { source, updatedAt: null, stations: [], error: (err as Error).message };
  }
}

const CACHE_TTL_MS = 30 * 60 * 1000;
let cache: { at: number; feeds: FeedResult[] } | null = null;
let inflight: Promise<FeedResult[]> | null = null;

/** All fresh stations from every feed, de-duplicated, cached for 30 minutes. */
export async function loadRetailerFeeds(): Promise<FeedResult[]> {
  if (cache && Date.now() - cache.at < CACHE_TTL_MS) return cache.feeds;
  inflight ??= Promise.all(RETAILER_FEEDS.map((f) => fetchFeed(f.source, f.url)))
    .then((feeds) => {
      cache = { at: Date.now(), feeds };
      return feeds;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

/**
 * The same forecourt can appear in more than one feed (e.g. a BP site in the
 * Moto feed, or in both a retailer feed and Fuel Finder). Different sources
 * use different site IDs for the same place, so stations with a postcode are
 * matched by postcode; the rest fall back to matching by their raw site ID.
 */
function dedupeKey(st: Station): string {
  const postcode = st.postcode.replace(/\s+/g, "").toUpperCase();
  return postcode || `id:${st.id.slice(st.id.indexOf(":") + 1)}`;
}

export function freshStations(feeds: FeedResult[]): Station[] {
  const bySite = new Map<string, Station>();
  for (const feed of feeds) {
    if (feed.stale) continue;
    for (const st of feed.stations) {
      const key = dedupeKey(st);
      const prev = bySite.get(key);
      if (!prev || st.updatedAt > prev.updatedAt) bySite.set(key, st);
    }
  }
  return [...bySite.values()];
}
