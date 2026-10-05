import { afterEach, describe, expect, it, vi } from "vitest";
import { searchPlaces } from "./geocode";

afterEach(() => vi.unstubAllGlobals());

// The cache lives at module level and persists across tests, so each test uses its own query.
describe("searchPlaces cache", () => {
	it("hits the network once for the same normalised query", async () => {
		const fetchMock = vi.fn(async () =>
			Response.json({ result: { postcode: "SW1A 1AA", latitude: 51.501, longitude: -0.1416 } }),
		);
		vi.stubGlobal("fetch", fetchMock);

		const first = await searchPlaces("SW1A 1AA");
		const second = await searchPlaces("  sw1a   1aa ");

		expect(fetchMock).toHaveBeenCalledTimes(1);
		expect(second).toEqual(first);
	});

	it("does not cache empty results", async () => {
		const fetchMock = vi.fn(async () => new Response("down", { status: 503 }));
		vi.stubGlobal("fetch", fetchMock);

		expect(await searchPlaces("Nowhereville")).toEqual([]);
		expect(await searchPlaces("Nowhereville")).toEqual([]);

		expect(fetchMock).toHaveBeenCalledTimes(2);
	});
});
