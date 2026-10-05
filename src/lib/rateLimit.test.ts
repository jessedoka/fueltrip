import { describe, expect, it } from "vitest";
import { allow, clientIp } from "./rateLimit";

// The window map lives at module level and persists across tests, so each test uses its own key.
describe("allow", () => {
	it("allows up to the limit, then blocks until the window resets", () => {
		const t = 1_000_000;
		expect([1, 2, 3].map(() => allow("a", 3, 60_000, t))).toEqual([true, true, true]);
		expect(allow("a", 3, 60_000, t + 59_999)).toBe(false);
		expect(allow("a", 3, 60_000, t + 60_000)).toBe(true);
	});

	it("counts keys separately", () => {
		expect(allow("b", 1, 60_000, 0)).toBe(true);
		expect(allow("b", 1, 60_000, 0)).toBe(false);
		expect(allow("c", 1, 60_000, 0)).toBe(true);
	});
});

describe("clientIp", () => {
	const req = (headers: Record<string, string>) => new Request("http://x/", { headers });

	it("takes the first X-Forwarded-For entry", () => {
		expect(clientIp(req({ "x-forwarded-for": " 203.0.113.7 , 10.0.0.1" }))).toBe("203.0.113.7");
	});

	it("falls back to X-Real-IP, then a shared key", () => {
		expect(clientIp(req({ "x-real-ip": "198.51.100.2" }))).toBe("198.51.100.2");
		expect(clientIp(req({}))).toBe("unknown");
	});
});
