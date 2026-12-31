import { ROOM_EVENTS, ROOMS } from "@/config/app";
import type { RoomPriceRow } from "./types";

// Room prices for the "Kamerprijzen" modal and the Players preview (Rik, 2026-12-14): from Quinbook's
// real price matrix, the ticket pool prices, instead of voucher item names (a copy that can drift; the
// weekday items are named "15% <Room> | ..." so they never matched, and Sherlock's Brain Fog has none).
// Proven read-only by the quinbook stream (docs/streams/quinbook.md, "Room prices", 2026-12-08):
//   GET /v1/event/{iEvent}?lang=en                        -> [0].ticketpools[] { iTicketPool, name, deleted }
//   GET /v1/Event/{iEvent}/ticketpools/{iTicketPool}/prices -> [{ minOrder, maxOrder, type, price, disabledAt, validFrom, validThru }]
// Columns by pool NAME, never by pool id, so a new pool from Quinbook just works:
//   "Weekdays" -> weekdays, "Weekends / Holidays" -> all days. A room with one live pool (Brain Fog,
//   "Launch discount") shows that price in both columns. Pools named "OLD ..." or deleted are skipped.

export type QbPoolPriceRow = {
  minOrder?: number | null;
  maxOrder?: number | null;
  type?: string | null;
  price?: number | null;
  disabledAt?: string | null;
  validFrom?: string | null;
  validThru?: string | null;
};
export type QbPool = { iTicketPool?: number; name?: string | null; deleted?: boolean | null };
export type PoolPrices = { iEvent: number; pools: { name: string; rows: QbPoolPriceRow[] }[] };

/** Pools to read for an event: live ones only. */
export const livePools = (pools: QbPool[] | null | undefined) =>
  (pools ?? []).filter((p) => p.iTicketPool && !p.deleted && !/^\s*OLD\b/i.test(p.name ?? ""));

const isWeekdays = (name: string) => /^\s*weekdays?\s*$/i.test(name);
const isWeekend = (name: string) => /weekend|holiday/i.test(name);

/** Per player count: the current total price in cents (type total, enabled, valid now, single count). */
export function priceByPlayers(rows: QbPoolPriceRow[], now: Date): Map<number, number> {
  const t = now.getTime();
  const best = new Map<number, { cents: number; from: number }>();
  for (const r of rows) {
    if (r.type !== "total" || r.disabledAt) continue;
    if (typeof r.minOrder !== "number" || r.minOrder !== r.maxOrder || typeof r.price !== "number") continue;
    const from = r.validFrom ? Date.parse(r.validFrom) : 0;
    if (r.validFrom && from > t) continue;
    if (r.validThru && Date.parse(r.validThru) < t) continue;
    const prev = best.get(r.minOrder);
    // Two valid rows for the same count: the one that started last wins.
    if (!prev || from >= prev.from) best.set(r.minOrder, { cents: Math.round(r.price * 100), from });
  }
  return new Map([...best].map(([n, v]) => [n, v.cents]));
}

/** Pure: pool prices of the room events -> modal rows. Rooms without usable pools are left out. */
export function roomPricesFromPools(events: PoolPrices[], now = new Date()): RoomPriceRow[] {
  const out: RoomPriceRow[] = [];
  for (const ev of events) {
    const room = ROOM_EVENTS[ev.iEvent]?.room;
    if (!room) continue;
    const pools = ev.pools.map((p) => ({ name: p.name, prices: priceByPlayers(p.rows, now) })).filter((p) => p.prices.size);
    if (!pools.length) continue;
    const wd = pools.find((p) => isWeekdays(p.name));
    const we = pools.find((p) => isWeekend(p.name));
    // One tariff for all days (Brain Fog "Launch discount"), or no named split: the same price twice.
    const single = !wd && !we && pools.length === 1 ? pools[0] : null;
    const weekdays = wd?.prices ?? single?.prices ?? null;
    const allDays = we?.prices ?? single?.prices ?? null;
    if (!weekdays && !allDays) continue;
    const counts = [...new Set([...(weekdays?.keys() ?? []), ...(allDays?.keys() ?? [])])].sort((a, b) => a - b);
    for (const n of counts) out.push({ room, players: String(n), weekdaysCents: weekdays?.get(n) ?? null, allDaysCents: allDays?.get(n) ?? null });
  }
  const rank = (r: string) => ROOMS.indexOf(r as (typeof ROOMS)[number]);
  return out.sort((a, b) => rank(a.room) - rank(b.room) || Number(a.players) - Number(b.players));
}

/** Pool rows win per room; a room the pools did not give keeps its rows from the item names (fallback). */
export function mergeRoomPrices(fromPools: RoomPriceRow[] | null, fromItems: RoomPriceRow[]): RoomPriceRow[] {
  if (!fromPools?.length) return fromItems;
  const covered = new Set(fromPools.map((r) => r.room));
  const rank = (r: string) => ROOMS.indexOf(r as (typeof ROOMS)[number]);
  return [...fromPools, ...fromItems.filter((r) => !covered.has(r.room))].sort((a, b) => rank(a.room) - rank(b.room) || parseInt(a.players) - parseInt(b.players));
}

// Live readout 2026-12-14 (orchestrator), same as docs/streams/quinbook.md 2026-12-08. Used as the demo
// price matrix and as the test fixture.
const total = (pairs: [number, number][]): QbPoolPriceRow[] => pairs.map(([n, eur]) => ({ minOrder: n, maxOrder: n, type: "total", price: eur, disabledAt: null, validFrom: null, validThru: null }));
export const DEMO_POOL_PRICES: PoolPrices[] = [
  { iEvent: 12770, pools: [{ name: "Weekdays", rows: total([[4, 199], [5, 209], [6, 219], [7, 239]]) }, { name: "Weekends / Holidays", rows: total([[4, 209], [5, 219], [6, 229], [7, 249]]) }] },
  { iEvent: 12943, pools: [{ name: "Weekdays", rows: total([[2, 149], [3, 149], [4, 159], [5, 169], [6, 179]]) }, { name: "Weekends / Holidays", rows: total([[2, 159], [3, 159], [4, 169], [5, 179], [6, 189]]) }] },
  { iEvent: 14287, pools: [{ name: "Weekdays", rows: total([[2, 219], [3, 219], [4, 229], [5, 239], [6, 249]]) }, { name: "Weekends / Holidays", rows: total([[2, 239], [3, 239], [4, 239], [5, 249], [6, 259]]) }] },
  { iEvent: 21097, pools: [{ name: "Launch discount", rows: total([[2, 90], [3, 120], [4, 140], [5, 150], [6, 165]]) }] },
];
