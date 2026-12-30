import "server-only";
import { livePools } from "@/lib/catalogue/room-prices";
import { quinbookGet } from "./client";

// Player minimum and maximum per room: Quinbook's ticket pool (`minOrder` / `maxOrder`) is the only
// source (Rik, 2026-12-30); this app keeps no copy. Same call as the booking portal:
//   GET /v1/slots/event/{iEvent}/{dd-MM-yyyy} -> event.slots[].ticketPool, event.additionalTicketpools[]
// Read 2026-12-30: Architect 2-6, Vault 4-7, Alchemist 2-6, Brain Fog 2-6, the same on weekdays and weekends.

export type RoomLimits = { min: number; max: number };
type QbLimitPool = { iTicketPool?: number; name?: string | null; deleted?: boolean | null; iSku?: number | null; minOrder?: number | null; maxOrder?: number | null };
export type QbEventSlots = {
  event?: { slots?: { ticketPool?: QbLimitPool | null }[] | null; additionalTicketpools?: QbLimitPool[] | null } | null;
};

/** Pure: the pool the booking was sold from (same iSku), else the pool on that day's slots. "OLD ..." pools never count. */
export function limitsFromEvent(body: QbEventSlots | null | undefined, iSku: number): RoomLimits | null {
  const usable = (pools: (QbLimitPool | null | undefined)[]) =>
    (livePools(pools.filter((p) => p != null)) as QbLimitPool[]).filter((p) => typeof p.minOrder === "number" && typeof p.maxOrder === "number");
  const onSlots = usable((body?.event?.slots ?? []).map((s) => s.ticketPool));
  const all = [...onSlots, ...usable(body?.event?.additionalTicketpools ?? [])];
  const pool = all.find((p) => p.iSku === iSku) ?? onSlots[0];
  return pool ? { min: pool.minOrder!, max: pool.maxOrder! } : null;
}

const CACHE_MS = 5 * 60 * 1000;
const cache = new Map<string, { at: number; body: QbEventSlots }>();

/** Tests only. */
export const clearRoomLimitsCache = () => cache.clear();

/** Limits for a booked room line; null when Quinbook does not give them (the caller decides, never a guess). */
export async function readRoomLimits(line: { iEvent?: number | null; iSku: number; slotStart?: string | null }): Promise<RoomLimits | null> {
  const day = /^(\d{4})-(\d{2})-(\d{2})/.exec(line.slotStart ?? "");
  if (!line.iEvent || !day) return null;
  const path = `/v1/slots/event/${line.iEvent}/${day[3]}-${day[2]}-${day[1]}`;
  const now = Date.now();
  for (const [key, v] of cache) if (now - v.at >= CACHE_MS) cache.delete(key);
  try {
    const body = cache.get(path)?.body ?? (await quinbookGet<QbEventSlots>(path));
    const limits = limitsFromEvent(body, line.iSku);
    if (limits && !cache.has(path)) cache.set(path, { at: now, body });
    if (!limits) console.warn("players: no player limits in Quinbook's answer", { iEvent: line.iEvent });
    return limits;
  } catch (e) {
    console.warn("players: reading the player limits failed", { iEvent: line.iEvent, error: e instanceof Error ? e.message.slice(0, 200) : "error" });
    return null;
  }
}
