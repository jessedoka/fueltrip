/**
 * Fixed-window rate limiter held in memory. Correct for a single Next.js
 * process (see docs/issue-3-progress.md, hosting decision); multiple instances
 * would each keep their own counts.
 */
const MAX_KEYS = 10_000;
const windows = new Map<string, { start: number; count: number }>();

/** Counts one request for `key`; returns false once `limit` is exceeded within `windowMs`. */
export function allow(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
	const w = windows.get(key);
	if (!w || now - w.start >= windowMs) {
		// Crude memory bound: dropping every window only ever lets extra requests through.
		if (windows.size >= MAX_KEYS) windows.clear();
		windows.set(key, { start: now, count: 1 });
		return true;
	}
	w.count++;
	return w.count <= limit;
}

/**
 * The client IP from the first X-Forwarded-For entry. Caddy replaces any
 * client-sent X-Forwarded-For unless trusted_proxies is set, so the first
 * entry can't be spoofed behind it.
 */
export function clientIp(request: Request): string {
	const forwarded = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
	return forwarded || request.headers.get("x-real-ip") || "unknown";
}
