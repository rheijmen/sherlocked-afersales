import "server-only";
import { ROOM_EVENTS } from "@/config/app";
import { DEMO_POOL_PRICES, priceByPlayers, type QbPoolPriceRow } from "@/lib/catalogue/room-prices";
import { serverEnv } from "@/lib/env";
import { amsterdamDate, layerShifts } from "@/lib/l1nda";
import { addDays, checkCalculation, hasHost, isOpen, playDateEnd, roomsForDay, slotPrice, type QbCalendarSlot, type RoomShift } from "@/lib/rounds/slots";
import { ROUND_DISCOUNT_PERCENT, ROUND_MAX_DAYS, type RoundDay, type RoundLineInput, type RoundPlan, type RoundQuote, type RoundsResponse, type RoundState } from "@/lib/rounds/types";
import { RoundStopped } from "@/lib/order/types";
import { amsterdamToIso } from "./bookings";
import { QuinbookError, quinbookGet, quinbookWrite } from "./client";
import { assertOwnCart, openOwnCart, withCartLock } from "./own-cart";
import { sendConfirmation } from "./confirmation";

// Route 2 against Quinbook (docs/streams/upsell.md 8.3 and 8.5). Reading: calendar + pool prices + L1nda roster.
// Booking, in this order: coupon -> cart -> add coupon -> calculate (must equal the price shown) -> checkout
// (silent) -> [Solo] -> payment record -> confirmation mail. Any stop before the payment: cancel the order,
// disable the coupon. A coupon is NEVER disabled after a sale: that would take the discount away when players
// are added later (docs/streams/quinbook.md, T5).
//
// Proven live by the quinbook stream: coupon + cart + calculate + checkout + payment record (T3), a slot with
// its own discount refuses the coupon (T8), cancel of an unpaid order (P7, shop item).
// Proven live 2026-12-31 (plan 8.6, no card): a slot sold at its own discount (P17), adding players to it (P18).
// The checkout must be silent: otherwise "Thanks for your booking!" goes out while the card is not charged yet
// (order 12052324, 37 s after checkout). After the payment sendConfirmation() lifts the silence (P8).

const day = (date: string) => `${date.slice(8, 10)}-${date.slice(5, 7)}-${date.slice(0, 4)}`;

// ---- reading ----

function cached<T>(ms: number, load: (key: string) => Promise<T>) {
  const mem = new Map<string, { at: number; value: Promise<T> }>();
  const get = (key: string, fresh = false): Promise<T> => {
    const now = Date.now();
    for (const [k, v] of mem) if (now - v.at >= ms) mem.delete(k);
    const hit = mem.get(key);
    if (hit && !fresh) return hit.value;
    const value = load(key);
    mem.set(key, { at: now, value });
    value.catch(() => mem.get(key)?.value === value && mem.delete(key));
    return value;
  };
  return Object.assign(get, { clear: () => mem.clear() });
}

const calendar = cached(20_000, async (date) => {
  const r = await quinbookGet<{ slots?: QbCalendarSlot[] | null }>(`/v1/Slots/calendar/${day(date)}?timezone=Europe/Amsterdam`);
  if (!Array.isArray(r?.slots)) throw new Error("Quinbook calendar: no slots in the answer");
  // Keep our rooms only: the calendar also lists other events.
  return r.slots.filter((s) => s.iEvent && ROOM_EVENTS[s.iEvent]);
});
/** key "<iEvent>/<iTicketPool>" -> total price in cents per player count. */
const poolPrices = cached(5 * 60_000, async (key) => {
  const [iEvent, pool] = key.split("/");
  const r = await quinbookGet<QbPoolPriceRow[] | { data?: QbPoolPriceRow[] }>(`/v1/Event/${iEvent}/ticketpools/${pool}/prices`);
  return priceByPlayers(Array.isArray(r) ? r : (r.data ?? []), new Date());
});
/** key "<from>/<to>". */
const roster = cached(2 * 60_000, (key) => layerShifts(key.slice(0, 10), key.slice(11)));

/** Tests only. */
export function clearRoundsCache() {
  calendar.clear();
  poolPrices.clear();
  roster.clear();
}

/** Open slots with prices for `count` days from `from`. Slots without a host are left out. */
export async function readRounds(from: string, count: number, now = new Date()): Promise<RoundsResponse> {
  const today = amsterdamDate(now);
  const dates = Array.from({ length: count }, (_, i) => addDays(from, i)).filter((d) => d >= today && d <= addDays(today, ROUND_MAX_DAYS));
  if (serverEnv().dataMode === "demo") return { today, days: demoDays(dates, now), rosterUnavailable: false };
  if (!dates.length) return { today, days: [], rosterUnavailable: false };
  let shifts: RoomShift[] | null = null;
  let rosterUnavailable = false;
  const [calendars] = await Promise.all([
    Promise.all(dates.map((d) => calendar(d))),
    serverEnv().route2HostCheck
      ? roster(`${dates[0]}/${dates[dates.length - 1]}`).then(
          (r) => void (shifts = r),
          (e) => {
            console.error("rounds: roster unreadable, no slots offered", { message: e instanceof Error ? e.message : "error" });
            rosterUnavailable = true;
          },
        )
      : null,
  ]);
  if (rosterUnavailable) return { today, days: [], rosterUnavailable };
  const keys = new Set(calendars.flatMap((slots, i) => slots.filter((s) => isOpen(s, dates[i], now)).map((s) => `${s.iEvent}/${s.iTicketPool}`)));
  const prices = new Map(await Promise.all([...keys].map(async (k) => [Number(k.split("/")[1]), await poolPrices(k)] as const)));
  return { today, days: dates.map((date, i) => ({ date, rooms: roomsForDay(calendars[i], date, now, shifts, prices) })), rosterUnavailable };
}

/** Looks the chosen slot up again (fresh) and builds the plan from Quinbook's own data. */
export async function quoteRound(l: RoundLineInput, now = new Date()): Promise<RoundQuote> {
  const date = l.start.slice(0, 10);
  const today = amsterdamDate(now);
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(l.start) || date < today || date > addDays(today, ROUND_MAX_DAYS)) return { ok: false, reason: "slot_gone" };
  try {
    const s = (await calendar(date, true)).find((x) => x.iEventSlot === l.slotId && x.start?.slice(0, 19) === l.start);
    if (!s || !isOpen(s, date, now)) return { ok: false, reason: "slot_gone" };
    if (serverEnv().route2HostCheck) {
      const shifts = await roster(`${date}/${date}`).catch(() => null);
      if (!shifts) return { ok: false, reason: "roster_unavailable" };
      if (!hasHost(s, shifts)) return { ok: false, reason: "no_host" };
    }
    const { minOrder, maxOrder, iSku } = s.ticketPool!;
    const list = (await poolPrices(`${s.iEvent}/${s.iTicketPool}`)).get(l.players);
    if (list === undefined || typeof minOrder !== "number" || typeof maxOrder !== "number" || l.players < minOrder || l.players > maxOrder) return { ok: false, reason: "players" };
    const price = slotPrice(list, s.priceAdjustment, l.players);
    if (!price) return { ok: false, reason: "slot_gone" };
    const plan: RoundPlan = { iEvent: s.iEvent!, room: ROOM_EVENTS[s.iEvent!].room, iSku: iSku!, iEventSlot: s.iEventSlot!, start: l.start, end: s.end!.slice(0, 19), players: l.players, ...price };
    return { ok: true, plan, today: date === today };
  } catch (e) {
    console.error("rounds: quote failed", { message: e instanceof Error ? e.message.slice(0, 200) : "error" });
    return { ok: false, reason: "unavailable" };
  }
}

// ---- booking ----

export type RoundCustomer = { iCustomer: number } | { firstName: string; lastName: string; emailAddress: string; language: string };
export type RoundBookInput = { saleId: string; hostId: string; hostName: string; test: boolean; plan: RoundPlan; customer: RoundCustomer; now: Date };
/** Stores progress before the next step, so whatever was made can always be found and undone. */
export type RoundProgress = (patch: Partial<RoundState>) => Promise<void>;

const data = <T>(r: unknown): T => ((r as { data?: T } | null)?.data ?? r) as T;
/** Quinbook answered "no": nothing was made. A timeout, network error or 5xx leaves that open. */
const refused = (e: unknown) => e instanceof QuinbookError && e.status >= 400 && e.status < 500;

async function slotStillOpen(plan: RoundPlan, now: Date): Promise<boolean> {
  const s = (await calendar(plan.start.slice(0, 10), true)).find((x) => x.iEventSlot === plan.iEventSlot && x.start?.slice(0, 19) === plan.start);
  return !!s && isOpen(s, plan.start.slice(0, 10), now);
}

/** Coupon, cart, price check, checkout. Throws RoundStopped; the caller then runs releaseRound. */
export async function reserveRound(input: RoundBookInput, progress: RoundProgress): Promise<{ orderId: number }> {
  const { plan, saleId } = input;
  try {
    let iCoupon: number | null = null;
    if (plan.coupon) {
      const c = data<{ iCoupon?: number; id?: number }>(
        await quinbookWrite(
          "POST",
          "/v1/Coupons/discount",
          {
            discountPercentage: ROUND_DISCOUNT_PERCENT,
            availableCount: 1,
            oncePerOrder: true,
            validFrom: new Date(input.now.getTime() - 60_000).toISOString(),
            validUntil: playDateEnd(plan.start, amsterdamToIso),
            alias: `${input.test ? "TEST-" : ""}BEURS-${saleId}`,
            description: `Beurs route 2, host ${input.hostId}`,
          },
          `round-coupon-${saleId}`,
        ),
      );
      iCoupon = c?.iCoupon ?? c?.id ?? null;
      if (!iCoupon) throw new RoundStopped({ reason: "coupon_failed" });
      await progress({ iCoupon });
    }
    // One cart at a time, and only our own line in it (own-cart.ts).
    return await withCartLock(async () => {
      const line = { iSku: plan.iSku, quantity: plan.players };
      const iCart = await openOwnCart({ ...line, iEvent: plan.iEvent, iEventSlot: plan.iEventSlot, slotStart: plan.start, slotEnd: plan.end });
      await progress({ iCart });
      if (iCoupon) await quinbookWrite("POST", `/v2/order/cart/${iCart}/coupons`, { iCoupon });
      const check = checkCalculation(data(await quinbookGet(`/v2/order/cart/${iCart}/calculate`)), plan);
      if (!check.ok) throw new RoundStopped(check);
      await assertOwnCart(iCart, [line]);

      await progress({ checkoutAt: input.now.toISOString() });
      const order = data<{ iOrder?: number; orderNumber?: string }>(
        await quinbookWrite(
          "POST",
          `/v2/order/cart/${iCart}/checkout`,
          { customer: input.customer, paymentHandler: "onsite", silent: true, internalInfo: `${input.test ? "TEST " : ""}Beurs route 2, sale ${saleId}, host ${input.hostName}` },
          `checkout-${saleId}`,
        ).catch(async (e) => {
          // Refused: no order was made, so there is nothing to look for later.
          if (refused(e)) await progress({ checkoutAt: undefined });
          throw e;
        }),
      );
      if (!order?.iOrder) throw new Error("Quinbook returned no order");
      await progress({ orderId: order.iOrder, orderNumber: order.orderNumber ?? null });
      return { orderId: order.iOrder };
    });
  } catch (e) {
    if (e instanceof RoundStopped) throw e;
    // Only status and path: a request body could hold guest data.
    console.error("round: booking stopped", { saleId, status: e instanceof QuinbookError ? e.status : null, message: e instanceof Error ? e.message.slice(0, 160) : "error" });
    const gone = refused(e) && !(await slotStillOpen(plan, input.now).catch(() => true));
    throw new RoundStopped({ reason: gone ? "slot_gone" : "failed" });
  }
}

type QbOrder = {
  iOrder?: number;
  orderNumber?: string | null;
  cancelled?: boolean | null;
  totalPayed?: number | null;
  internalInfo?: string | null;
  payments?: { amount?: number | null; reference?: string | null }[] | null;
};
const readOrder = async (iOrder: number) => data<QbOrder>(await quinbookGet(`/v2/order/${iOrder}`));

/** The checkout answer got lost: find our order on the play date by the sale id in its internal note. */
async function findOrder(saleId: string, plan: RoundPlan): Promise<number | null> {
  const date = plan.start.slice(0, 10);
  type Row = { iOrder: number; cancelled?: boolean | null; orderItems?: { iEvent?: number | null }[] | null };
  for (let offset = 0; offset < 1000; offset += 100) {
    const j = await quinbookGet<Row[] | { items?: Row[]; data?: Row[] }>(`/v2/order?datefield=serviceAt&datefrom=${date}&dateto=${date}&limit=100&offset=${offset}`);
    const rows = Array.isArray(j) ? j : (j.items ?? j.data ?? []);
    for (const r of rows) {
      if (r.cancelled || !(r.orderItems ?? []).some((i) => i.iEvent === plan.iEvent)) continue;
      if ((await readOrder(r.iOrder)).internalInfo?.includes(saleId)) return r.iOrder;
    }
    if (rows.length < 100) break;
  }
  return null;
}

/**
 * Undo everything of a sale that was not paid. Safe to repeat. Throws when something is still open, so the
 * sweep tries again; never touches an order that has money on it.
 */
export async function releaseRound(input: { saleId: string; plan: RoundPlan; state: RoundState; reason: string }, progress: RoundProgress): Promise<void> {
  const { state, saleId } = input;
  let orderId = state.orderId ?? null;
  if (!orderId && state.checkoutAt) {
    orderId = await findOrder(saleId, input.plan);
    if (orderId) await progress({ orderId });
    // The order list can run behind: only believe "no order" once some time has passed.
    else if (Date.now() - Date.parse(state.checkoutAt) < 10 * 60_000) throw new Error("round: checkout outcome still unknown");
  }
  if (orderId) {
    const order = await readOrder(orderId);
    if (!order.cancelled) {
      if ((order.totalPayed ?? 0) > 0) throw new Error(`round: order ${orderId} has a payment, not cancelled`);
      await quinbookWrite("POST", `/v2/order/${orderId}/cancel`, { refundMethod: "none", reason: `Beurs route 2: ${input.reason}` }, `round-cancel-${saleId}`);
      // The `cancelled` field, not the status number (seen: 99 unpaid, 8 after a payment).
      if (!(await readOrder(orderId)).cancelled) throw new Error(`round: order ${orderId} is not cancelled`);
    }
  } else if (state.iCart) {
    await quinbookWrite("DELETE", `/v2/order/cart/${state.iCart}`).catch((e) => {
      if (!(e instanceof QuinbookError && e.status === 404)) throw e;
    });
  }
  if (state.iCoupon) await quinbookWrite("POST", `/v1/Coupons/${state.iCoupon}/disable`, { disabled: true, disabledReason: "Beurs route 2: not sold" });
  await progress({ releasedAt: new Date().toISOString() });
}

/** After the card payment: record it on the order, then mail the guest. Safe to repeat. */
export async function confirmRound(
  input: { saleId: string; orderId: number; amountCents: number; transactionCode: string },
  wait: (ms: number) => Promise<unknown> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<{ orderNumber: string | null; mail: "sent" | "failed" }> {
  let orderNumber: string | null = null;
  for (let attempt = 1; ; attempt++) {
    try {
      const o = await readOrder(input.orderId);
      orderNumber = o.orderNumber ?? null;
      if (o.cancelled) throw new Error(`round: order ${input.orderId} was cancelled, but it is paid`);
      // Read before writing: an earlier try whose answer got lost must not record the payment twice.
      if (!(o.payments ?? []).some((p) => p.reference === input.transactionCode))
        await quinbookWrite("POST", `/v2/order/${input.orderId}/payments`, { amount: input.amountCents / 100, paymentHandler: "sumup", reference: input.transactionCode }, `payment-${input.saleId}`);
      break;
    } catch (e) {
      if (attempt >= 3) throw e;
      await wait(attempt * 1500);
    }
  }
  const mail = await sendConfirmation(input.orderId).then(
    (r) => (r?.success === false ? ("failed" as const) : ("sent" as const)),
    () => "failed" as const,
  );
  if (mail === "failed") console.error("round: confirmation mail not sent", { saleId: input.saleId, orderId: input.orderId });
  return { orderNumber, mail };
}

// ---- demo ----

/** Fixed, made-up slots for the demo mode: prices from the demo price table, no Quinbook or L1nda. */
function demoDays(dates: string[], now: Date): RoundDay[] {
  const HOURS: Record<number, string[]> = { 12943: ["10:00", "13:30", "17:30", "22:30"], 12770: ["12:00", "19:30", "22:00"], 14287: ["14:00", "22:00"], 21097: ["12:00", "16:00"] };
  return dates.map((date) => {
    const wd = new Date(`${date}T12:00:00Z`).getUTCDay();
    const slots: QbCalendarSlot[] = [];
    const prices = new Map<number, Map<number, number>>();
    for (const ev of DEMO_POOL_PRICES) {
      const list = priceByPlayers((ev.pools[wd === 0 || wd === 6 ? ev.pools.length - 1 : 0] ?? ev.pools[0]).rows, now);
      prices.set(ev.iEvent, list);
      const n = [...list.keys()];
      for (const [i, t] of (HOURS[ev.iEvent] ?? []).entries()) {
        if ((wd + i + ev.iEvent) % 4 === 0) continue; // some slots are taken
        const start = `${date}T${t}:00`;
        const own = ev.iEvent === 12770 && i === 2 ? { discountPerc: 10, filter: '{"min_order":1}' } : null;
        slots.push({ iEventSlot: ev.iEvent * 10 + i, iEvent: ev.iEvent, type: "mask", isAvailable: true, start, end: start, iTicketPool: ev.iEvent, ticketPool: { iSku: 1, minOrder: Math.min(...n), maxOrder: Math.max(...n) }, priceAdjustment: own });
      }
    }
    // One room without a host now and then, to show that state.
    const rooms = roomsForDay(slots, date, now, null, prices);
    return { date, rooms: rooms.map((r) => (r.iEvent === 21097 && wd % 3 === 1 ? { ...r, slots: [], empty: "no_host" as const } : r)) };
  });
}
