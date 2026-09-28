import { describe, expect, it } from "vitest";
import { freshStations, normalisePrice, parseFeed, parseFeedDate, type RawFeed } from "./retailerFeeds";

describe("parseFeedDate", () => {
  it("reads UK summer time as BST", () => {
    expect(parseFeedDate("28/09/2026 10:23:03")?.toISOString()).toBe("2026-09-28T09:23:03.000Z");
  });
  it("reads UK winter time as GMT", () => {
    expect(parseFeedDate("15/01/2026 10:00:00")?.toISOString()).toBe("2026-01-15T10:00:00.000Z");
  });
  it("rejects junk", () => {
    expect(parseFeedDate("yesterday")).toBeNull();
  });
});

describe("normalisePrice", () => {
  it("keeps pence, converts pounds, drops nonsense", () => {
    expect(normalisePrice(172.9)).toBe(172.9);
    expect(normalisePrice(1.459)).toBe(145.9);
    expect(normalisePrice("150.6")).toBe(150.6);
    expect(normalisePrice(0)).toBeNull();
    expect(normalisePrice(9999)).toBeNull();
  });
});

describe("parseFeed", () => {
  const now = new Date("2026-09-28T12:00:00Z");
  const raw: RawFeed = {
    last_updated: "28/09/2026 10:00:00",
    stations: [
      { site_id: "a", brand: "ESSO", address: "1 Road", postcode: "BL2 1JR", location: { latitude: 53.5, longitude: -2.4 }, prices: { E10: 170.9, B7: 197.9 } },
      { site_id: "gib", brand: "Morrisons", location: { latitude: "36.14", longitude: "-5.36" }, prices: { E10: 150 } },
      { site_id: "noprice", location: { latitude: 53, longitude: -1 }, prices: {} },
    ],
  };

  it("keeps UK stations with prices and tidies brand names", () => {
    const feed = parseFeed("Esso", raw, now);
    expect(feed.stale).toBe(false);
    expect(feed.stations).toHaveLength(1);
    expect(feed.stations[0]).toMatchObject({ id: "Esso:a", brand: "Esso", prices: { E10: 170.9, B7: 197.9 } });
  });

  it("marks old feeds stale and leaves them out", () => {
    const old = parseFeed("Esso", { ...raw, last_updated: "01/05/2026 10:00:00" }, now);
    expect(old.stale).toBe(true);
    expect(freshStations([old])).toHaveLength(0);
  });

  it("de-duplicates a site that appears in two feeds", () => {
    const a = parseFeed("Esso", raw, now);
    const b = parseFeed("Moto", { ...raw, last_updated: "28/09/2026 11:00:00" }, now);
    const merged = freshStations([a, b]);
    expect(merged).toHaveLength(1);
    expect(merged[0].source).toBe("Moto");
  });
});
