import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const env = { ...process.env };
const NOW = new Date("2026-10-01T12:00:00Z");

beforeEach(() => {
  process.env.FUEL_FINDER_CLIENT_ID = "test-id";
  process.env.FUEL_FINDER_CLIENT_SECRET = "test-secret";
});

afterEach(() => {
  process.env = { ...env };
  vi.restoreAllMocks();
  vi.resetModules();
});

/**
 * Fakes the Fuel Finder API by URL instead of call order: the real
 * loadFuelFinderStations() fetches station pages and price pages
 * concurrently (via Promise.all), so a fixed call-order queue would be
 * fragile. `pages` maps "pfs" / "fuel-prices" to an array of pages; batch 1
 * is pages[0], batch 2 is pages[1], and so on. Running out of pages (or
 * requesting one past the end) returns an empty array, which is what makes
 * the real pagination loop in getAllPages() stop.
 */
function mockApi(pages: { pfs?: unknown[][]; "fuel-prices"?: unknown[][] }) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      // Real shape from generate_access_token: wrapped in { success, data, message }.
      return { ok: true, json: async () => ({ success: true, data: { access_token: "tok", expires_in: 3600 } }) };
    }
    const batch = Number(new URL(url).searchParams.get("batch-number"));
    const key = url.includes("fuel-prices") ? "fuel-prices" : "pfs";
    const page = pages[key]?.[batch - 1] ?? [];
    return { ok: true, json: async () => page };
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("loadFuelFinderStations", () => {
  it("maps and joins station metadata with prices", async () => {
    mockApi({
      pfs: [
        [
          {
            node_id: "A1",
            // trading_name is the site's own name, brand_name is the chain —
            // Station.brand should come from brand_name, not trading_name.
            trading_name: "FORECOURT 4",
            brand_name: "BP",
            location: {
              address_line_1: "1 Ring Road",
              city: "Reading",
              postcode: "RG1 1AA",
              latitude: 51.45,
              longitude: -0.97,
            },
          },
        ],
      ],
      "fuel-prices": [
        [
          {
            node_id: "A1",
            fuel_prices: [
              { fuel_type: "E10", price: 1.429, price_last_updated: "2026-09-30T09:00:00Z" },
              { fuel_type: "B7_STANDARD", price: 1.519, price_last_updated: "2026-09-30T09:00:00Z" },
              { fuel_type: "HVO", price: 1.8, price_last_updated: "2026-09-30T09:00:00Z" },
            ],
          },
        ],
      ],
    });

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);

    expect(result.source).toBe("Fuel Finder");
    expect(result.stations).toHaveLength(1);
    expect(result.stations[0]).toMatchObject({
      id: "Fuel Finder:A1",
      brand: "BP",
      postcode: "RG1 1AA",
      prices: { E10: 142.9, B7: 151.9 },
    });
    // HVO isn't a grade our app supports, so it's dropped, not just kept by chance.
    expect(Object.keys(result.stations[0].prices).sort()).toEqual(["B7", "E10"]);
  });

  it("follows pagination across multiple batches", async () => {
    mockApi({
      pfs: [
        [{ node_id: "A1", brand_name: "BP", location: { postcode: "RG1 1AA", latitude: 51.45, longitude: -0.97 } }],
        [{ node_id: "A2", brand_name: "Shell", location: { postcode: "SW1 1AA", latitude: 51.5, longitude: -0.1 } }],
      ],
      "fuel-prices": [
        [{ node_id: "A1", fuel_prices: [{ fuel_type: "E10", price: 1.429, price_last_updated: "2026-09-30T09:00:00Z" }] }],
        [{ node_id: "A2", fuel_prices: [{ fuel_type: "E10", price: 1.399, price_last_updated: "2026-09-30T09:00:00Z" }] }],
      ],
    });

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);
    expect(result.stations.map((s) => s.id).sort()).toEqual(["Fuel Finder:A1", "Fuel Finder:A2"]);
  });

  it("drops stations with no usable price", async () => {
    mockApi({
      pfs: [[{ node_id: "A2", brand_name: "Shell", location: { postcode: "SW1 1AA", latitude: 51.5, longitude: -0.1 } }]],
      "fuel-prices": [[]],
    });

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);
    expect(result.stations).toHaveLength(0);
  });

  it("drops individual price rows older than the staleness window, even when the station is otherwise valid", async () => {
    // Confirmed live: a real forecourt came through with a price 63 days
    // old. Fuel Finder doesn't publish one feed-wide timestamp like the
    // retailer feeds do — each price row ages independently, so each row
    // needs its own staleness check rather than trusting the station.
    mockApi({
      pfs: [[{ node_id: "A1", brand_name: "Esso", location: { postcode: "LE3 2FU", latitude: 52.63, longitude: -1.17 } }]],
      "fuel-prices": [
        [
          {
            node_id: "A1",
            fuel_prices: [
              { fuel_type: "E10", price: 1.559, price_last_updated: "2026-09-30T09:00:00Z" }, // 1 day old: fresh
              { fuel_type: "B7_STANDARD", price: 1.759, price_last_updated: "2026-07-30T09:00:00Z" }, // 63 days old: stale
            ],
          },
        ],
      ],
    });

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);
    expect(result.stations).toHaveLength(1);
    expect(result.stations[0].prices).toEqual({ E10: 155.9 });
  });

  it("drops a station entirely when every price row is stale", async () => {
    mockApi({
      pfs: [[{ node_id: "A1", brand_name: "Esso", location: { postcode: "LE3 2FU", latitude: 52.63, longitude: -1.17 } }]],
      "fuel-prices": [
        [{ node_id: "A1", fuel_prices: [{ fuel_type: "E10", price: 1.559, price_last_updated: "2026-07-30T09:00:00Z" }] }],
      ],
    });

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);
    expect(result.stations).toHaveLength(0);
  });

  it("returns an error result instead of throwing when the token request fails", async () => {
    const fetchMock = vi.fn().mockImplementationOnce(async () => ({ ok: false, status: 401, json: async () => ({}) }));
    vi.stubGlobal("fetch", fetchMock);

    const { loadFuelFinderStations } = await import("./fuelfinder");
    const result = await loadFuelFinderStations(NOW);
    expect(result.stations).toHaveLength(0);
    expect(result.error).toMatch(/401/);
  });
});
