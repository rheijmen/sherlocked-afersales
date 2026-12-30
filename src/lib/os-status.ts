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

export type OsSoloStatus = {
  id: string;
  name: string;
  light: SoloLight["color"];
  reason: SoloLight["label"];
  /** Why there is no status (light grey): no_status, timeout, unreachable, http_404, ... Null when read. */
  error: string | null;
  raw: { status: "ONLINE" | "OFFLINE" | null; batteryLevel: number | null; lastActivity: string | null; connectionType: string | null; firmwareVersion: string | null };
  readAt: string;
};

/** One entry per paired Solo; a failed status read stays that Solo's own grey entry. */
export function osSoloStatus(reader: PairedReader, read: ReaderStatusRead, now: number): OsSoloStatus {
  const live = read.ok ? read.live : null;
  const light = soloLight(true, live, false, { now });
  return {
    id: reader.id,
    name: reader.name,
    light: light.color,
    reason: light.label,
    error: read.ok ? null : read.reason,
    raw: {
      status: live ? (live.online ? "ONLINE" : "OFFLINE") : null,
      batteryLevel: live?.batteryLevel ?? null,
      lastActivity: live?.lastActivity ?? null,
      connectionType: live?.connectionType ?? null,
      firmwareVersion: live?.firmwareVersion ?? null,
    },
    readAt: new Date(now).toISOString(),
  };
}

type Deps = {
  pairedReaders: () => Promise<PairedReader[]>;
  readReaderStatus: (id: string) => Promise<ReaderStatusRead>;
  now?: () => number;
  env?: Record<string, string | undefined>;
};

let cache: { at: number; readers: OsSoloStatus[] } | null = null;
/** Tests only. */
export const resetOsStatusCache = () => {
  cache = null;
};

/** The whole answer of GET /api/readers/status (the route only turns it into a response). */
export async function osStatus(secretHeader: string | null, deps: Deps): Promise<{ status: number; body: Record<string, unknown> }> {
  const auth = checkOsSecret(secretHeader, deps.env);
  if (auth === "off") return { status: 404, body: { error: "not_found" } };
  if (auth === "denied") return { status: 401, body: { error: "unauthorized" } };
  const now = deps.now ?? Date.now;
  const t = now();
  if (cache && t - cache.at < OS_STATUS_CACHE_MS) return { status: 200, body: { cached: true, readers: cache.readers } };
  let readers: PairedReader[];
  try {
    readers = await deps.pairedReaders();
  } catch (e) {
    const kind = e instanceof Error && "kind" in e ? String((e as { kind: unknown }).kind) : "unreachable";
    console.error("os reader status failed", { kind });
    return { status: 502, body: { error: kind === "not_configured" ? "sumup_not_configured" : "sumup_unreachable" } };
  }
  const reads = await Promise.all(readers.map((r) => deps.readReaderStatus(r.id).catch((): ReaderStatusRead => ({ ok: false, reason: "unreachable" }))));
  const list = readers.map((r, i) => osSoloStatus(r, reads[i], now()));
  cache = { at: t, readers: list };
  return { status: 200, body: { cached: false, readers: list } };
}
