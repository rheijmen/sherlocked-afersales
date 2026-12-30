import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { soloLight, type SoloLight } from "@/lib/solo-light";
import type { PairedReader, ReaderStatusRead } from "@/lib/readers";

// GET /api/readers/status for OS (Rik, 2026-12-30: messages to Marcello). Read-only, server to server.
// The light and reason come from lib/solo-light (the same rules as the iPads); the raw values are
// SumUp's last known status. No merchant code, no secrets, no host or guest data.

/** OS polls; this keeps SumUp calls down to one round per 30 s per server instance. */
export const OS_STATUS_CACHE_MS = 30_000;

/** "off": OS_STATUS_SECRET not set (endpoint answers 404). "ok" or "denied" (401). Constant time. */
export function checkOsSecret(given: string | null, env: Record<string, string | undefined> = process.env): "off" | "ok" | "denied" {
  const secret = (env.OS_STATUS_SECRET ?? "").trim();
  if (!secret) return "off";
  if (!given) return "denied";
  // Hash both so the comparison has a fixed length and does not leak the secret's length.
  const a = createHash("sha256").update(given).digest();
  const b = createHash("sha256").update(secret).digest();
  return timingSafeEqual(a, b) ? "ok" : "denied";
}

/** Per-call SumUp timeouts for OS (it gives up after 8 s): list 2.5 s, then every Solo in parallel 3 s. */
export const OS_LIST_TIMEOUT_MS = 2_500;
export const OS_STATUS_TIMEOUT_MS = 3_000;

/**
 * One Solo as OS PR 103 reads it (fixed snake_case names; extra fields are ignored by OS). grey is
 * "unknown" on the wire. Every value is SumUp's last known state, as of last_activity.
 */
export type OsSoloStatus = {
  id: string;
  name: string;
  battery_level: number | null;
  connection_type: string | null;
  last_activity: string | null;
  /** When SumUp was asked for this Solo (for a cached answer: that round). Null when it was not asked. */
  asked_at: string | null;
  light: "green" | "orange" | "red" | "unknown";
  // Extras (OS ignores them):
  status: "ONLINE" | "OFFLINE" | null;
  reason: SoloLight["label"];
  /** Why there is no status (light unknown): no_status, not_configured, timeout, unreachable, http_404, ... */
  error: string | null;
  firmware_version: string | null;
};

/** One entry per paired Solo; a failed status read stays that Solo's own "unknown" entry. */
export function osSoloStatus(reader: PairedReader, read: ReaderStatusRead, askedAt: number, now: number): OsSoloStatus {
  const live = read.ok ? read.live : null;
  const light = soloLight(true, live, false, { now });
  return {
    id: reader.id,
    name: reader.name,
    battery_level: live?.batteryLevel ?? null,
    connection_type: live?.connectionType ?? null,
    last_activity: live?.lastActivity ?? null,
    asked_at: !read.ok && read.reason === "not_configured" ? null : new Date(askedAt).toISOString(),
    light: light.color === "grey" ? "unknown" : light.color,
    status: live ? (live.online ? "ONLINE" : "OFFLINE") : null,
    reason: light.label,
    error: read.ok ? null : read.reason,
    firmware_version: live?.firmwareVersion ?? null,
  };
}

type Deps = {
  pairedReaders: (opts: { timeoutMs?: number }) => Promise<PairedReader[]>;
  readReaderStatus: (id: string, opts: { timeoutMs?: number }) => Promise<ReaderStatusRead>;
  now?: () => number;
  env?: Record<string, string | undefined>;
};

let cache: { at: number; body: { asked_at: string; readers: OsSoloStatus[] } } | null = null;
/** Tests only. */
export const resetOsStatusCache = () => {
  cache = null;
};

/**
 * The whole answer of GET /api/readers/status (the route only turns it into a response).
 * Never a 200 with an empty list: no paired Solo, or the list unreadable, is a 502.
 */
export async function osStatus(secretHeader: string | null, deps: Deps): Promise<{ status: number; body: Record<string, unknown> }> {
  const auth = checkOsSecret(secretHeader, deps.env);
  if (auth === "off") return { status: 404, body: { error: "not_found" } };
  if (auth === "denied") return { status: 401, body: { error: "unauthorized" } };
  const now = deps.now ?? Date.now;
  const t = now();
  if (cache && t - cache.at < OS_STATUS_CACHE_MS) return { status: 200, body: { ...cache.body, cached: true } };
  let readers: PairedReader[];
  try {
    readers = await deps.pairedReaders({ timeoutMs: OS_LIST_TIMEOUT_MS });
  } catch (e) {
    const kind = e instanceof Error && "kind" in e ? String((e as { kind: unknown }).kind) : "unreachable";
    console.error("os reader status failed", { kind });
    return { status: 502, body: { error: kind === "not_configured" ? "sumup_not_configured" : "sumup_unreachable" } };
  }
  if (!readers.length) return { status: 502, body: { error: "no_paired_readers" } };
  const askedAt = now();
  const reads = await Promise.all(
    readers.map((r) => deps.readReaderStatus(r.id, { timeoutMs: OS_STATUS_TIMEOUT_MS }).catch((): ReaderStatusRead => ({ ok: false, reason: "unreachable" }))),
  );
  const done = now();
  const body = { asked_at: new Date(askedAt).toISOString(), readers: readers.map((r, i) => osSoloStatus(r, reads[i], askedAt, done)) };
  cache = { at: t, body };
  return { status: 200, body: { ...body, cached: false } };
}
