// Vercel's schedule calls GET /api/cron/rounds with "Authorization: Bearer <CRON_SECRET>".
// No server-only imports: the proxy uses isCronRequest.

export const CRON_ROUNDS_PATH = "/api/cron/rounds";

/** Exactly GET /api/cron/rounds: no trailing slash, no sub-path, no other method. */
export const isCronRequest = (method: string, pathname: string): boolean => method === "GET" && pathname === CRON_ROUNDS_PATH;

/** Constant-time check of the bearer secret. No secret configured: never allowed. */
export async function cronAllowed(authorization: string | null, secret: string | undefined): Promise<boolean> {
  const want = (secret ?? "").trim();
  if (!want) return false;
  const { createHash, timingSafeEqual } = await import("node:crypto");
  const h = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(h(authorization ?? ""), h(`Bearer ${want}`));
}
