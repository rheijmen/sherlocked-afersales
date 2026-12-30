import "server-only";
import { describeKeyRefusal, sumUpApiKey } from "@/lib/sumup/api-key";
import { serverEnv } from "@/lib/env";
import { isSilent } from "@/lib/solo-light";

// Paired SumUp Solo readers, for the tablet's one-time "which reader is mine" choice.
// Read-only: GET /v0.1/merchants/{merchant_code}/readers (SumUp Cloud API, "List Readers";
// documented in developer.sumup.com openapi.json, used by the sumup stream's SumUpClient.listReaders).
// Verified 2026-12-09 (read-only): one reader "TEST-beurs-solo", status "paired", device.model "solo".
// Only id, name, status and model leave the server.

export type PairedReader = { id: string; name: string; status: string; model: string | null };

export class ReadersError extends Error {
  constructor(
    message: string,
    public kind: "not_configured" | "unreachable",
  ) {
    super(message);
    this.name = "ReadersError";
  }
}

const SUMUP = "https://api.sumup.com";
const DEMO_READERS: PairedReader[] = [
  { id: "demo-solo-1", name: "DEMO Solo 1", status: "paired", model: "solo" },
  { id: "demo-solo-2", name: "DEMO Solo 2", status: "paired", model: "solo" },
];

const headers = () => ({
  Accept: "application/json",
  "User-Agent": "sherlocked-aftersales",
  // In the cloud sandbox a proxy injects the real key; on Vercel SUMUP_API_KEY is required.
  Authorization: `Bearer ${sumUpApiKey() ?? "injected-by-proxy"}`,
});

let merchantCache: string | null = null;
async function merchantCode(): Promise<string> {
  const fromEnv = (process.env.SUMUP_MERCHANT_CODE ?? "").trim();
  if (fromEnv) return fromEnv;
  if (merchantCache) return merchantCache;
  const r = await fetch(`${SUMUP}/v0.1/me`, { headers: headers(), cache: "no-store" });
  if (r.status === 401 || r.status === 403) throw new ReadersError(describeKeyRefusal(r.status), "not_configured");
  if (!r.ok) throw new ReadersError(`SumUp /v0.1/me HTTP ${r.status}`, "unreachable");
  const code = ((await r.json()) as { merchant_profile?: { merchant_code?: string } }).merchant_profile?.merchant_code;
  if (!code) throw new ReadersError("SumUp merchant code not found", "not_configured");
  merchantCache = code;
  return code;
}

const usesSumUp = () => serverEnv().dataMode === "live" || !!process.env.SUMUP_MERCHANT_CODE || !!sumUpApiKey();

/** Readers a tablet may pick. Demo mode without SumUp settings: two demo readers. */
export async function pairedReaders(): Promise<PairedReader[]> {
  if (!usesSumUp()) return DEMO_READERS;
  let res: Response;
  try {
    res = await fetch(`${SUMUP}/v0.1/merchants/${encodeURIComponent(await merchantCode())}/readers`, { headers: headers(), cache: "no-store" });
  } catch (e) {
    if (e instanceof ReadersError) throw e;
    throw new ReadersError(`SumUp not reachable: ${e instanceof Error ? e.message : String(e)}`, "unreachable");
  }
  if (res.status === 401 || res.status === 403) throw new ReadersError(describeKeyRefusal(res.status), "not_configured");
  if (!res.ok) throw new ReadersError(`SumUp readers HTTP ${res.status}`, "unreachable");
  const body = (await res.json()) as { items?: { id: string; name?: string; status?: string; device?: { model?: string } }[] };
  return (body.items ?? [])
    .filter((r) => r.status === "paired")
    .map((r) => ({ id: r.id, name: r.name ?? r.id, status: r.status ?? "unknown", model: r.device?.model ?? null }));
}

/** True when `id` is one of the paired readers (checked server-side before every payment). */
export async function isPairedReader(id: unknown): Promise<boolean> {
  if (typeof id !== "string" || !id) return false;
  return (await pairedReaders()).some((r) => r.id === id);
}

/** state: what the Solo shows (IDLE, WAITING_FOR_CARD, WAITING_FOR_PIN, ...), null when not reported. */
export type ReaderLiveStatus = { online: boolean; batteryLevel: number | null; state: string | null; connectionType?: string | null; lastActivity?: string | null };

/**
 * Last known status of a reader: GET /v0.1/merchants/{code}/readers/{id}/status (SumUp "Get a Reader
 * Status", read-only; data.status ONLINE/OFFLINE, data.battery_level 0-100; Solo firmware >= 3.3.39.0).
 * Null when unknown (demo readers, older firmware, SumUp error): the picker then shows nothing.
 */
export async function readerStatus(readerId: string): Promise<ReaderLiveStatus | null> {
  if (!usesSumUp()) return null;
  try {
    const res = await fetch(`${SUMUP}/v0.1/merchants/${encodeURIComponent(await merchantCode())}/readers/${encodeURIComponent(readerId)}/status`, {
      headers: headers(),
      cache: "no-store",
      signal: AbortSignal.timeout(4000),
    });
    if (!res.ok) return null;
    const d = ((await res.json()) as { data?: { status?: string; battery_level?: number; state?: string; connection_type?: string; last_activity?: string } }).data;
    if (!d?.status) return null;
    return {
      online: d.status === "ONLINE",
      batteryLevel: typeof d.battery_level === "number" ? Math.round(d.battery_level) : null,
      state: typeof d.state === "string" ? d.state : null,
      // Last connection SumUp saw: "Wi-Fi", or mobile data ("lte", "umts", "edge", "gprs"), "usb", "btle".
      connectionType: typeof d.connection_type === "string" ? d.connection_type : null,
      // When the Solo last reported anything. ONLINE with an old last_activity is not proof of life.
      lastActivity: typeof d.last_activity === "string" ? d.last_activity : null,
    };
  } catch {
    return null;
  }
}

/**
 * Status after contacting the Solo itself. SumUp has no "refresh status" call: the status is always the
 * last one it kept. "Get Reader Settings" is the only read-only call that reaches an online Solo ("the
 * settings reported by the device"), so for an old reading we make that call and read the status again.
 * SumUp does not document that this renews battery_level; if it does not, the old reading stays, with
 * its time. Only for a silent Solo, so never during a payment. The settings hold the menu-lock passcode:
 * the body is discarded unread.
 */
export async function askReaderStatus(readerId: string): Promise<ReaderLiveStatus | null> {
  const before = await readerStatus(readerId);
  if (!before?.online || !isSilent(before.lastActivity)) return before;
  try {
    const res = await fetch(`${SUMUP}/v0.1/merchants/${encodeURIComponent(await merchantCode())}/readers/${encodeURIComponent(readerId)}/settings`, {
      headers: headers(),
      cache: "no-store",
      signal: AbortSignal.timeout(6000),
    });
    await res.body?.cancel();
  } catch {
    return before;
  }
  return (await readerStatus(readerId)) ?? before;
}
