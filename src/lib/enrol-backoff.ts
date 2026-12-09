// Per-client backoff for /api/enrol (per server instance; the long code is the real protection).

const failures = new Map<string, { n: number; until: number }>();
const MAX_KEYS = 1000;
const KEEP_MS = 15 * 60 * 1000; // forget a client 15 min after its backoff ended

// Vercel sets x-vercel-forwarded-for (not overwritable by a proxy in front); x-forwarded-for is the fallback.
export function clientKey(req: Request): string {
  const h = req.headers;
  const raw = h.get("x-vercel-forwarded-for") ?? h.get("x-real-ip") ?? h.get("x-forwarded-for") ?? "";
  return raw.split(",")[0].trim() || "unknown";
}

/** Seconds left in this client's backoff, or 0. */
export function backoffLeft(key: string, now = Date.now()): number {
  const f = failures.get(key);
  return f && now < f.until ? Math.ceil((f.until - now) / 1000) : 0;
}

export function recordFailure(key: string, now = Date.now()) {
  const n = (failures.get(key)?.n ?? 0) + 1;
  failures.delete(key);
  for (const [k, v] of failures) if (now > v.until + KEEP_MS) failures.delete(k);
  while (failures.size >= MAX_KEYS) failures.delete(failures.keys().next().value as string); // oldest first
  failures.set(key, { n, until: now + Math.min(2 ** n, 300) * 1000 }); // 2 s, 4 s, ... max 5 min
}

export function clearFailures(key: string) {
  failures.delete(key);
}

export function failureCount() {
  return failures.size;
}
