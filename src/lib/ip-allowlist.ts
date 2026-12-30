// Access by IP whitelist, the same shape as the host cockpit (rheijmen/sherlocked-hostcockpit,
// middleware.js + lib/access.js): a request from a whitelisted address passes without a code; from
// anywhere else only the admin route (a code, once, then a signed cookie) gets in.
// Rik, 2026-12-10: the addresses live in Sherlocked OS.
//
// Source of the list, first one that has entries:
//   1. Sherlocked OS: app_settings row "aftersales", json.ipWhitelist = [{ ip, label }]
//      (edited in OS > After Sales > Settings; read through the same connection as the host list mode)
//   2. env ALLOWED_IPS = "1.2.3.4,5.6.7.8" (fallback, and for environments without the OS database)
// No entries from either: there is no whitelist and only the code route applies.
// Runtime-agnostic except for the OS read, which is injected, so the pure parts run in tests as is.

export type AllowlistSource = "os" | "env" | "none";
export type Allowlist = { ips: string[]; source: AllowlistSource };

/** Lower case, IPv4-mapped IPv6 ("::ffff:1.2.3.4") as plain IPv4. */
export function canonicalIp(ip: unknown): string {
  let s = String(ip ?? "").trim().toLowerCase();
  if (s.startsWith("::ffff:") && s.includes(".")) s = s.slice(7);
  return s;
}

const IPV4 = /^(25[0-5]|2[0-4]\d|1?\d?\d)(\.(25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;
const IPV6 = /^[0-9a-f:]{2,39}$/;
/** A single address only: no ranges, no wildcards, no host names. */
export function isIpAddress(s: string): boolean {
  return IPV4.test(s) || (s.includes(":") && IPV6.test(s));
}

export function parseIpList(csv: string | undefined): string[] {
  return [...new Set((csv ?? "").split(",").map(canonicalIp).filter(isIpAddress))];
}

/** The OS value: [{ ip, label }] (labels are for people; only the addresses are used here). */
export function ipsFromSetting(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.map((e) => canonicalIp((e as { ip?: unknown } | null)?.ip)).filter(isIpAddress))];
}

/** Beurs Settings in OS: one row per address, assigned per app. Only active rows for this app count. */
export const OS_WHITELIST_SQL =
  "select w.address from beurs_ip_whitelist w join beurs_ip_whitelist_apps a on a.entry_id = w.id where w.active and a.app = $1";

/** Own switch for the OS whitelist read, independent of the sales log: OS_IP_WHITELIST_ENABLED plus DATABASE_URL. */
export function osWhitelistEnabled(env: Record<string, string | undefined>): boolean {
  return /^(1|true|on|yes)$/i.test((env.OS_IP_WHITELIST_ENABLED ?? "").trim()) && !!(env.DATABASE_URL ?? "").trim();
}

export function isIpAllowed(ip: string | null, list: string[]): boolean {
  const c = canonicalIp(ip);
  return !!c && list.includes(c);
}

/**
 * The visitor's address. On Vercel x-vercel-forwarded-for is set by the platform and cannot be
 * overwritten by the visitor ("we currently overwrite the X-Forwarded-For header and do not forward
 * external IPs"); x-forwarded-for is only the local fallback.
 */
export function clientIp(headers: Headers): string | null {
  const raw = headers.get("x-vercel-forwarded-for") ?? headers.get("x-real-ip") ?? headers.get("x-forwarded-for") ?? "";
  const ip = canonicalIp(raw.split(",")[0]);
  return isIpAddress(ip) ? ip : null;
}

const CACHE_MS = 30 * 1000; // as the cockpit: a change in OS reaches the tablets within half a minute
let cache: { at: number; value: Allowlist } | null = null;

/**
 * The current whitelist. Never throws: when OS cannot be read the last good list is kept, then the
 * env fallback. `readOs` returns the OS rows as [{ip}], or null when OS is not connected.
 */
export async function loadAllowlist(readOs: () => Promise<unknown | null>, env: Record<string, string | undefined>, now = Date.now()): Promise<Allowlist> {
  if (cache && now - cache.at < CACHE_MS) return cache.value;
  let value: Allowlist | null = null;
  try {
    const ips = ipsFromSetting(await readOs());
    if (ips.length) value = { ips, source: "os" };
  } catch (e) {
    console.error("[ip-allowlist] OS read failed", e instanceof Error ? e.message : e);
    if (cache?.value.source === "os") value = cache.value; // keep the last good OS list
  }
  if (!value) {
    const ips = parseIpList(env.ALLOWED_IPS);
    value = ips.length ? { ips, source: "env" } : { ips: [], source: "none" };
  }
  cache = { at: now, value };
  return value;
}

export function clearAllowlistCache() {
  cache = null;
}
