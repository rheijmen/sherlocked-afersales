import "server-only";
import { ROOM_EVENTS, ROOMS } from "@/config/app";
import { maskEmail, shortName } from "@/lib/format";
import { amsterdamDate } from "@/lib/l1nda";
import { weekendFromSkuName } from "@/lib/players";
import { quinbookGet } from "./client";

// Today's room bookings from Quinbook, read-only. Same read as the host cockpit
// (lib/quinbook.js): GET /v2/order?datefield=serviceAt&datefrom=D&dateto=D, paged by 100, cancelled
// orders skipped, only items on one of our four room events. Search by email: the same list with
// &search=<email> (quinbook stream, 2026-12-08).
//
// Guest data: the full email stays in this server-side cache (to send a voucher to the chosen
// guest); callers get a short name, a masked email, room, start, group size. Nothing is logged
// except HTTP status codes.

type QbItem = { iEvent?: number | null; quantity?: number | null; skuName?: string | null; slotStart?: string | null };
type QbOrder = {
  iOrder: number;
  cancelled?: boolean | null;
  serviceAt?: string | null;
  customer?: { iCustomer?: number | null; firstName?: string | null; lastName?: string | null; emailAddress?: string | null } | null;
  orderItems?: QbItem[] | null;
};

export type LiveBooking = {
  ref: string;
  room: string;
  start: string; // ISO (UTC)
  end: string; // ISO, start + game length
  firstName: string;
  shortName: string;
  email: string | null;
  maskedEmail: string;
  /** Quinbook customer of the booker (server-side only; used to book a voucher for this guest). */
  customerId: number | null;
  players: number;
  weekend: boolean;
};

/** "2026-12-10 18:00:00" (Amsterdam wall time, as Quinbook gives it) -> ISO UTC. */
export function amsterdamToIso(local: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(local);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m.map(Number) as unknown as number[];
  const guess = Date.UTC(y, mo - 1, d, h, mi, s || 0);
  // Offset of Amsterdam at that moment (CET +60 / CEST +120 minutes).
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }).formatToParts(new Date(guess));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value);
  const asLocal = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return new Date(guess - (asLocal - guess)).toISOString();
}

/** Pure: Quinbook order rows -> one booking per order, room and start time (as the host cockpit). */
export function toBookings(orders: QbOrder[], today: string): LiveBooking[] {
  const out = new Map<string, LiveBooking>();
  for (const o of orders) {
    if (o.cancelled) continue;
    const c = o.customer ?? {};
    const first = (c.firstName ?? "").trim();
    const full = [first, (c.lastName ?? "").trim()].filter(Boolean).join(" ");
    const email = (c.emailAddress ?? "").trim() || null;
    for (const it of o.orderItems ?? []) {
      const ev = it.iEvent != null ? ROOM_EVENTS[Number(it.iEvent)] : undefined;
      if (!ev) continue; // shop, voucher and other items
      const local = it.slotStart || o.serviceAt || "";
      if (!local.startsWith(today)) continue; // item on another day
      const start = amsterdamToIso(local);
      if (!start) continue;
      const key = `${o.iOrder}|${ev.room}|${start}`;
      const b = out.get(key) ?? {
        ref: `qb-${o.iOrder}-${ROOMS.indexOf(ev.room)}-${Date.parse(start) / 60000}`,
        room: ev.room,
        start,
        end: new Date(Date.parse(start) + ev.gameMinutes * 60000).toISOString(),
        firstName: first,
        shortName: full ? shortName(full) : "Gast",
        email,
        maskedEmail: email ? maskEmail(email) : "",
        customerId: Number.isInteger(c.iCustomer) && Number(c.iCustomer) > 0 ? Number(c.iCustomer) : null,
        players: 0,
        weekend: weekendFromSkuName(it.skuName),
      };
      b.players += Number(it.quantity) || 0;
      out.set(key, b);
    }
  }
  return [...out.values()].sort((a, b) => ROOMS.indexOf(a.room as (typeof ROOMS)[number]) - ROOMS.indexOf(b.room as (typeof ROOMS)[number]) || a.start.localeCompare(b.start));
}

/** Played, playing or still to come, relative to now. */
export function whenOf(b: Pick<LiveBooking, "start" | "end">, now = new Date()): "done" | "now" | "next" {
  const t = now.getTime();
  if (t >= Date.parse(b.end)) return "done";
  if (t >= Date.parse(b.start)) return "now";
  return "next";
}

/**
 * Players flow: "now" from the start until the next BOOKED group in the same room starts (Rik,
 * 2026-12-11), capped at the computed end + capMinutes for the last group or a long gap. Only booked
 * groups count (today's bookings); empty slots of the room are not read. Once the next group has
 * started, the earlier one is "done", so at most one group per room is "now".
 */
export function playersWhenOf(
  b: Pick<LiveBooking, "room" | "start" | "end">,
  sameDay: Pick<LiveBooking, "room" | "start">[],
  now = new Date(),
  capMinutes = 0,
): "done" | "now" | "next" {
  const t = now.getTime();
  const start = Date.parse(b.start);
  if (t < start) return "next";
  const nextStart = sameDay
    .filter((o) => o.room === b.room && Date.parse(o.start) > start)
    .reduce((min, o) => Math.min(min, Date.parse(o.start)), Infinity);
  const until = Math.min(nextStart, Date.parse(b.end) + capMinutes * 60_000);
  return t < until ? "now" : "done";
}

async function listOrders(today: string, search?: string): Promise<QbOrder[]> {
  const all: QbOrder[] = [];
  const q = search ? `&search=${encodeURIComponent(search)}` : "";
  for (let offset = 0; offset < 1000; offset += 100) {
    let j: QbOrder[] | { items?: QbOrder[]; data?: QbOrder[] };
    try {
      j = await quinbookGet(`/v2/order?datefield=serviceAt&datefrom=${today}&dateto=${today}&sort=service_at&direction=asc&limit=100&offset=${offset}${q}`);
    } catch (e) {
      // Rethrow without the URL: it can hold a guest's email (search=).
      const status = (e as { status?: number }).status ?? 0;
      throw new Error(`Quinbook order list failed (HTTP ${status})`);
    }
    const rows = Array.isArray(j) ? j : (j.items ?? j.data ?? []);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}

// Server cache per instance, stale-while-revalidate (2026-12-10): fresh for 45 s; up to 5 min old
// it is served at once while a refresh runs in the background (the route passes next/server
// after()). Concurrent requests share one Quinbook read. Guest data only lives in this memory.
const FRESH_MS = 45 * 1000;
const STALE_MS = 5 * 60 * 1000;
let cache: { day: string; at: number; list: LiveBooking[] } | null = null;
let inFlight: Promise<LiveBooking[]> | null = null;
export let lastTiming: { listMs: number; pages: number; rows: number } | null = null;

async function load(day: string): Promise<LiveBooking[]> {
  inFlight ??= (async () => {
    const t0 = Date.now();
    const orders = await listOrders(day);
    const list = toBookings(orders, day);
    lastTiming = { listMs: Date.now() - t0, pages: Math.max(1, Math.ceil(orders.length / 100)), rows: orders.length };
    cache = { day, at: Date.now(), list };
    return list;
  })().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

/**
 * Today's bookings. `background`: how to run a refresh after the response (route: after()).
 * Returns where the answer came from, for the Server-Timing header.
 */
export async function todaysBookingsSWR(now = new Date(), background?: (work: () => Promise<unknown>) => void): Promise<{ list: LiveBooking[]; source: "fresh" | "stale" | "load" }> {
  const day = amsterdamDate(now);
  const age = cache && cache.day === day ? Date.now() - cache.at : Infinity;
  if (cache && age < FRESH_MS) return { list: cache.list, source: "fresh" };
  if (cache && age < STALE_MS && background) {
    background(() => load(day).catch(() => undefined));
    return { list: cache.list, source: "stale" };
  }
  return { list: await load(day), source: "load" };
}

/** Today's bookings (fresh within 45 s, else read now). */
export async function todaysBookings(now = new Date()): Promise<LiveBooking[]> {
  return (await todaysBookingsSWR(now)).list;
}

/** Today's booking on this email (exact match after Quinbook's search), or null. */
export async function todaysBookingByEmail(email: string, now = new Date()): Promise<LiveBooking | null> {
  const want = email.trim().toLowerCase();
  if (!want) return null;
  const day = amsterdamDate(now);
  const list = toBookings(await listOrders(day, want), day);
  return list.find((b) => (b.email ?? "").toLowerCase() === want) ?? null;
}

/** Full email for a ref from today's list (server-side only, for sending the voucher). */
export async function customerForRef(ref: string): Promise<number | null> {
  return (await todaysBookings()).find((b) => b.ref === ref)?.customerId ?? null;
}

export async function emailForRef(ref: string): Promise<string | null> {
  return (await todaysBookings()).find((b) => b.ref === ref)?.email ?? null;
}
