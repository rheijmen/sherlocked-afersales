import { ROOM_EVENTS, ROOMS } from "@/config/app";
import { ROUND_DISCOUNT_PERCENT, ROUND_LEAD_MINUTES, type RoundPrice, type RoundRoom } from "./types";

// Pure rules for which slots are offered and at what price. Reading Quinbook and L1nda: src/lib/quinbook/rounds.ts.

/** One row of GET /v1/Slots/calendar/{dd-MM-yyyy} (read live 2026-12-31); only the fields used here. */
export type QbCalendarSlot = {
  iEventSlot?: number | null;
  iEvent?: number | null;
  type?: string | null;
  isAvailable?: boolean | null;
  start?: string | null;
  end?: string | null;
  iTicketPool?: number | null;
  ticketPool?: { iSku?: number | null; minOrder?: number | null; maxOrder?: number | null } | null;
  priceAdjustment?: QbSlotDiscount | null;
};
export type QbSlotDiscount = { discountPerc?: number | null; discountAmount?: number | null; price?: number | null; filter?: string | null };

/** A host shift on a room: L1nda layer name and Amsterdam wall times. No names. */
export type RoomShift = { layer: string; from: string; to: string };

/** Quinbook room event -> start of the L1nda layer name. */
const LAYER: Record<string, string> = { "The Architect": "architect", "The Vault": "vault", "The Alchemist": "alchemist", "Sherlock's Brain Fog": "sherlock's brain fog" };

/** Wall time as a number, for comparing and subtracting minutes (not a real instant). */
const wall = (local: string) => Date.parse(`${local.slice(0, 19)}Z`);

/** Current Amsterdam wall time, "2027-01-02T19:30:00". */
export function amsterdamNow(now: Date): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(now);
  const g = (t: string) => p.find((x) => x.type === t)!.value;
  return `${g("year")}-${g("month")}-${g("day")}T${g("hour")}:${g("minute")}:${g("second")}`;
}

/** "2027-01-02" + n days. */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** Open for sale in Quinbook on this date, in one of our rooms, and not about to start. */
export function isOpen(s: QbCalendarSlot, date: string, now: Date): boolean {
  if (!s.iEvent || !ROOM_EVENTS[s.iEvent] || !s.iEventSlot || !s.iTicketPool || !s.ticketPool?.iSku || !s.start || !s.end) return false;
  if (s.type !== "mask" || s.isAvailable !== true || !s.start.startsWith(date)) return false;
  // Quinbook holds placeholder slots at 23:55 on some rooms; nobody plays those.
  if (s.start.slice(11, 16) === "23:55") return false;
  return wall(s.start) - wall(amsterdamNow(now)) >= ROUND_LEAD_MINUTES * 60_000;
}

/** Is one host on this room from 10 minutes before the start until the end of the slot? */
export function hasHost(s: Pick<QbCalendarSlot, "iEvent" | "start" | "end">, shifts: RoomShift[]): boolean {
  const layer = LAYER[ROOM_EVENTS[s.iEvent ?? 0]?.room ?? ""];
  if (!layer || !s.start || !s.end) return false;
  return shifts.some((h) => h.layer.trim().toLowerCase().startsWith(layer) && wall(h.from) <= wall(s.start!) - 10 * 60_000 && wall(h.to) >= wall(s.end!));
}

/**
 * Price for one player count. A slot with a discount of its own is sold at that price without our coupon,
 * also when it is less than 15% (Rik, 2026-12-30): Quinbook refuses the coupon there (error -444).
 * null: a form of discount we have never seen calculated, so the slot is not offered.
 */
export function slotPrice(listCents: number, own: QbSlotDiscount | null | undefined, players: number): (RoundPrice & { coupon: boolean }) | null {
  if (!own) return { listCents, priceCents: Math.round((listCents * (100 - ROUND_DISCOUNT_PERCENT)) / 100), coupon: true };
  let min = 1;
  try {
    min = Number((JSON.parse(own.filter || "{}") as { min_order?: unknown }).min_order ?? 1) || 1;
  } catch {
    return null;
  }
  if (players < min) return { listCents, priceCents: listCents, coupon: false };
  if (typeof own.discountPerc === "number" && own.discountPerc) return { listCents, priceCents: Math.round((listCents * (100 - own.discountPerc)) / 100), coupon: false };
  if (typeof own.discountAmount === "number" && own.discountAmount) return { listCents, priceCents: Math.max(0, listCents - Math.round(own.discountAmount * 100)), coupon: false };
  return null;
}

/** Prices for every player count the slot takes: the pool's own limits and price rows. */
export function slotPrices(s: QbCalendarSlot, list: Map<number, number>): Record<number, RoundPrice> {
  const out: Record<number, RoundPrice> = {};
  const { minOrder, maxOrder } = s.ticketPool ?? {};
  if (typeof minOrder !== "number" || typeof maxOrder !== "number") return out; // never guess the limits
  for (const [n, cents] of list) {
    if (n < minOrder || n > maxOrder) continue;
    const p = slotPrice(cents, s.priceAdjustment, n);
    if (p) out[n] = { listCents: p.listCents, priceCents: p.priceCents };
  }
  return out;
}

/** One day -> the four rooms in the fixed order. `shifts` null: the roster check is switched off. */
export function roomsForDay(slots: QbCalendarSlot[], date: string, now: Date, shifts: RoomShift[] | null, prices: Map<number, Map<number, number>>): RoundRoom[] {
  return ROOMS.map((room) => {
    const iEvent = Number(Object.keys(ROOM_EVENTS).find((k) => ROOM_EVENTS[Number(k)].room === room));
    const open = slots.filter((s) => s.iEvent === iEvent && isOpen(s, date, now));
    const staffed = shifts ? open.filter((s) => hasHost(s, shifts)) : open;
    const out = staffed
      .map((s) => ({ id: s.iEventSlot!, start: s.start!.slice(0, 19), prices: slotPrices(s, prices.get(s.iTicketPool!) ?? new Map()) }))
      .filter((s) => Object.keys(s.prices).length)
      .sort((a, b) => a.start.localeCompare(b.start));
    return { iEvent, room, slots: out, empty: out.length ? null : open.length && !staffed.length ? "no_host" : "full" };
  });
}

type QbCalculate = { totalPrice?: number | null; total?: number | null; totalDiscount?: number | null; couponErrors?: unknown; items?: { couponErrors?: unknown }[] | null };

/**
 * The check before the Solo: Quinbook must calculate exactly the price the guest saw. Adding a refused
 * coupon still answers 200, so this is the only proof that the discount is really there.
 */
export function checkCalculation(calc: QbCalculate, plan: { priceCents: number; coupon: boolean }): { ok: true } | { ok: false; reason: "coupon_failed" } | { ok: false; reason: "price_changed"; priceCents: number } {
  const total = calc.totalPrice ?? calc.total;
  const cents = typeof total === "number" && Number.isFinite(total) ? Math.round(total * 100) : null;
  const errors = [calc.couponErrors, ...(calc.items ?? []).map((i) => i?.couponErrors)].flatMap((e) => (Array.isArray(e) ? (e as { error?: unknown }[]) : []));
  if (cents === null) return { ok: false, reason: "coupon_failed" };
  if (plan.coupon) {
    // -444: the slot got a discount of its own in the meantime; its price is then Quinbook's.
    if (errors.length && errors.every((e) => e?.error === -444)) return { ok: false, reason: "price_changed", priceCents: cents };
    if (errors.length || !((calc.totalDiscount ?? 0) > 0)) return { ok: false, reason: "coupon_failed" };
  }
  return cents === plan.priceCents ? { ok: true } : { ok: false, reason: "price_changed", priceCents: cents };
}

/** End of the play date in Amsterdam, in UTC: the coupon must live until then (Rik, 2026-12-29). */
export const playDateEnd = (start: string, toIso: (local: string) => string | null): string | null => toIso(`${start.slice(0, 10)}T23:59:59`);
