import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// Route 2 / "Nog een ronde" (docs/streams/upsell.md section 8) against a fake Quinbook that keeps its own
// carts, orders and coupons: the real rounds.ts, round-booker.ts, orders.ts and sale service run on top.

const { FakeError } = vi.hoisted(() => ({
  FakeError: class extends Error {
    constructor(
      public status: number,
      public body: unknown = null,
    ) {
      super(`HTTP ${status}`);
    }
  },
}));
type Call = { method: string; path: string; body: unknown };
const qb = vi.hoisted(() => ({
  calls: [] as Call[],
  slots: [] as Record<string, unknown>[],
  orders: new Map<number, Record<string, unknown> & { cancelled: boolean; totalPayed: number; payments: { amount: number; reference: string }[] }>(),
  coupons: new Map<number, { disabled: boolean; body: Record<string, unknown> }>(),
  cartCoupon: null as number | null,
  cart: null as Record<string, unknown> | null,
  /** Called before each write; throw to fail it. "after": the write happened, the answer got lost. */
  hook: null as ((c: Call) => void | "after") | null,
  couponError: null as number | null,
  list: 160,
}));
const writes = () => qb.calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);

vi.mock("@/lib/quinbook/client", async () => {
  const get = async (path: string) => {
    qb.calls.push({ method: "GET", path, body: null });
    if (path.startsWith("/v1/Slots/calendar/")) return { events: [], slots: qb.slots };
    if (path.includes("/ticketpools/")) return [2, 3, 4, 5, 6, 7].map((n) => ({ type: "total", price: qb.list + (n - 4) * 20, minOrder: n, maxOrder: n, disabledAt: null }));
    if (path.endsWith("/calculate")) {
      const list = qb.list + (Number(qb.cart!.quantity) - 4) * 20;
      const slot = qb.slots.find((s) => s.iEventSlot === qb.cart!.iEventSlot) as { priceAdjustment?: { discountPerc: number } | null };
      const own = slot?.priceAdjustment?.discountPerc ?? 0;
      const err = qb.cartCoupon && (own || qb.couponError) ? [{ error: own ? -444 : qb.couponError }] : [];
      const perc = own || (qb.cartCoupon && !err.length ? 15 : 0);
      return { totalPrice: (list * (100 - perc)) / 100, totalDiscount: (list * perc) / 100, items: [{ couponErrors: err }] };
    }
    if (path === "/v2/order/cart/55") return { iCart: 55, items: [{ iCartItem: 1, ...qb.cart }] };
    if (path.startsWith("/v2/order?")) return [...qb.orders].map(([iOrder, o]) => ({ iOrder, cancelled: o.cancelled, orderItems: [{ iEvent: o.iEvent }], customer: { iCustomer: 1, emailAddress: "x@example.com" } }));
    const m = /^\/v2\/order\/(\d+)$/.exec(path);
    if (m) return { iOrder: Number(m[1]), orderNumber: `Q-${m[1]}`, ...structuredClone(qb.orders.get(Number(m[1]))!) };
    throw new FakeError(404);
  };
  const write = async (method: string, path: string, body?: unknown) => {
    const c = { method, path, body };
    qb.calls.push(c);
    const lost = qb.hook?.(c) === "after";
    const out = ((): unknown => {
      if (path === "/v1/Coupons/discount") {
        const id = 700 + qb.coupons.size;
        qb.coupons.set(id, { disabled: false, body: body as Record<string, unknown> });
        return { iCoupon: id };
      }
      if (path === "/v2/order/cart/items") return (qb.cart = body as Record<string, unknown>), { iCart: 55, items: [{ iCartItem: 1, ...qb.cart }] };
      if (/cart\/55\/coupons$/.test(path)) return (qb.cartCoupon = (body as { iCoupon: number }).iCoupon), {};
      if (/cart\/55\/checkout$/.test(path)) {
        const id = 9000 + qb.orders.size;
        qb.orders.set(id, { cancelled: false, totalPayed: 0, payments: [], iEvent: qb.cart!.iEvent, ...(body as object) });
        return { iOrder: id };
      }
      const m = /^\/v2\/order\/(\d+)\/(payments|cancel|resend-confirmation|flags)$/.exec(path);
      if (m) {
        const o = qb.orders.get(Number(m[1]))!;
        if (m[2] === "cancel") o.cancelled = true;
        if (m[2] === "flags") Object.assign(o, body);
        if (m[2] === "payments") o.payments.push(body as never), (o.totalPayed += (body as { amount: number }).amount);
        return { success: true };
      }
      const d = /^\/v1\/Coupons\/(\d+)\/disable$/.exec(path);
      if (d) return (qb.coupons.get(Number(d[1]))!.disabled = true), {};
      return {};
    })();
    if (lost) throw new Error("socket hang up");
    return out;
  };
  return { QuinbookError: FakeError, quinbookGet: get, quinbookWrite: write };
});
const shifts = vi.hoisted(() => ({ list: [] as { layer: string; from: string; to: string }[], down: false }));
vi.mock("@/lib/l1nda", async (orig) => ({
  ...(await orig<typeof import("@/lib/l1nda")>()),
  layerShifts: async () => {
    if (shifts.down) throw new Error("L1nda down");
    return shifts.list;
  },
}));
vi.mock("@/lib/ip-allowlist-os", () => ({ readOsIpWhitelist: async () => null }));

import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { cronAllowed } from "@/lib/cron-auth";
import { sanitizeLines } from "@/lib/order/lines";
import { toOsRows } from "@/lib/order/os-log";
import { createSaleService } from "@/lib/order/service";
import type { Sale, SaleLog } from "@/lib/order/types";
import type { PaymentResult } from "@/lib/payment/types";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";
import { quinbookRoundBooker } from "@/lib/quinbook/round-booker";
import { clearRoundsCache, readRounds } from "@/lib/quinbook/rounds";
import { checkCalculation, hasHost, isOpen, playDateEnd, slotPrice, type QbCalendarSlot } from "@/lib/rounds/slots";
import { amsterdamToIso } from "@/lib/quinbook/bookings";
import { proxy } from "@/proxy";

// Saturday 2 January 2027, 12:00 in Amsterdam.
const NOW = new Date("2027-01-02T11:00:00Z");
const host = HOSTS.find((h) => !h.test)!;
const testHost = HOSTS.find((h) => h.test)!;
const slot = (o: object = {}): QbCalendarSlot & Record<string, unknown> => ({
  iEventSlot: 11,
  iEvent: 12943,
  type: "mask",
  isAvailable: true,
  start: "2027-01-02T19:30:00",
  end: "2027-01-02T20:30:00",
  iTicketPool: 67374,
  ticketPool: { iSku: 214767, minOrder: 2, maxOrder: 6 },
  priceAdjustment: null,
  ...o,
});
const own10 = { price: null, discountPerc: 10, discountAmount: null, filter: '{"min_order":1}' };
const shift = { layer: "Architect", from: "2027-01-02T12:00:00", to: "2027-01-02T23:00:00" };

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ["Date"] });
  for (const [k, v] of Object.entries({ DATA_MODE: "live", QUINBOOK_CLIENT_ID: "x", QUINBOOK_CLIENT_SECRET: "x", ORDERS_ENABLED: "1", ROUTE2_ENABLED: "1", CRON_SECRET: "test-cron-secret-123", QUINBOOK_CUSTOMER_FROM_BOOKING: "1", VOUCHER_TO_EMAIL_ENABLED: "1" })) vi.stubEnv(k, v);
  Object.assign(qb, { calls: [], slots: [slot()], cart: null, cartCoupon: null, hook: null, couponError: null, list: 160 });
  qb.orders.clear();
  qb.coupons.clear();
  Object.assign(shifts, { list: [shift], down: false });
  clearRoundsCache();
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("which slots are offered", () => {
  it("only open slots of our rooms, not about to start, no 23:55 placeholders", () => {
    const d = "2027-01-02";
    expect(isOpen(slot(), d, NOW)).toBe(true);
    for (const o of [{ type: "booking" }, { type: "block" }, { isAvailable: false }, { iEvent: 21010 }, { start: "2027-01-02T23:55:00" }, { start: "2027-01-03T19:30:00" }, { ticketPool: null }]) expect(isOpen(slot(o), d, NOW)).toBe(false);
    expect(isOpen(slot({ start: "2027-01-02T12:10:00" }), d, NOW)).toBe(true);
    expect(isOpen(slot({ start: "2027-01-02T12:09:00" }), d, NOW)).toBe(false);
  });

  it("needs one host on that room from 10 minutes before until the end", () => {
    const s = slot();
    expect(hasHost(s, [shift])).toBe(true);
    expect(hasHost(s, [{ ...shift, layer: "Vault" }])).toBe(false);
    expect(hasHost(s, [{ ...shift, from: "2027-01-02T19:21:00" }])).toBe(false);
    expect(hasHost(s, [{ ...shift, to: "2027-01-02T20:29:00" }])).toBe(false);
    // Two shifts that only cover it together: nobody is there the whole game.
    expect(hasHost(s, [{ ...shift, to: "2027-01-02T20:00:00" }, { ...shift, from: "2027-01-02T20:00:00" }])).toBe(false);
    expect(hasHost(slot({ iEvent: 21097 }), [{ ...shift, layer: "Sherlock's Brain Fog", to: "2027-01-03T01:00:00" }])).toBe(true);
  });

  it("lists rooms in the fixed order with a reason when empty, limits and prices from Quinbook", async () => {
    qb.slots = [slot(), slot({ iEventSlot: 12, iEvent: 12770, iTicketPool: 67146, ticketPool: { iSku: 213771, minOrder: 4, maxOrder: 7 } })];
    const r = await readRounds("2027-01-02", 1, NOW);
    expect(r.days[0].rooms.map((x) => [x.room, x.empty])).toEqual([["The Architect", null], ["The Vault", "no_host"], ["The Alchemist", "full"], ["Sherlock's Brain Fog", "full"]]);
    expect(r.days[0].rooms[0].slots[0]).toEqual({
      id: 11,
      start: "2027-01-02T19:30:00",
      prices: { 2: { listCents: 12000, priceCents: 10200 }, 3: { listCents: 14000, priceCents: 11900 }, 4: { listCents: 16000, priceCents: 13600 }, 5: { listCents: 18000, priceCents: 15300 }, 6: { listCents: 20000, priceCents: 17000 } },
    });
  });

  it("L1nda unreachable: nothing offered; check switched off: every open slot", async () => {
    shifts.down = true;
    expect(await readRounds("2027-01-02", 1, NOW)).toMatchObject({ days: [], rosterUnavailable: true });
    vi.stubEnv("ROUTE2_HOST_CHECK", "off");
    expect((await readRounds("2027-01-02", 1, NOW)).days[0].rooms[0].slots).toHaveLength(1);
  });

  it("never reads past dates or more than six weeks ahead", async () => {
    expect((await readRounds("2027-01-01", 1, NOW)).days).toEqual([]);
    expect((await readRounds("2027-02-14", 1, NOW)).days).toEqual([]);
    expect(qb.calls).toEqual([]);
  });
});

describe("price", () => {
  it("15% with our coupon, or the slot's own discount without it, also when that is less", () => {
    expect(slotPrice(16000, null, 4)).toEqual({ listCents: 16000, priceCents: 13600, coupon: true });
    expect(slotPrice(16000, own10, 4)).toEqual({ listCents: 16000, priceCents: 14400, coupon: false });
    expect(slotPrice(16000, { discountAmount: 12.5, filter: null }, 4)).toEqual({ listCents: 16000, priceCents: 14750, coupon: false });
    expect(slotPrice(16000, { ...own10, filter: '{"min_order":5}' }, 4)).toEqual({ listCents: 16000, priceCents: 16000, coupon: false });
    // A fixed slot price was never seen in Quinbook's calculation: not offered.
    expect(slotPrice(16000, { price: 99, filter: null }, 4)).toBeNull();
  });
  it("only Quinbook's own calculation decides that the discount is there", () => {
    const p = { priceCents: 13600, coupon: true };
    expect(checkCalculation({ totalPrice: 136, totalDiscount: 24, items: [{ couponErrors: [] }] }, p)).toEqual({ ok: true });
    expect(checkCalculation({ totalPrice: 160, totalDiscount: 0, items: [{ couponErrors: [{ error: -400 }] }] }, p)).toEqual({ ok: false, reason: "coupon_failed" });
    expect(checkCalculation({ totalPrice: 160, totalDiscount: 0 }, p)).toEqual({ ok: false, reason: "coupon_failed" });
    expect(checkCalculation({ totalPrice: 144, totalDiscount: 16, items: [{ couponErrors: [{ error: -444 }] }] }, p)).toEqual({ ok: false, reason: "price_changed", priceCents: 14400 });
    expect(checkCalculation({ totalPrice: 150, totalDiscount: 10 }, { priceCents: 13600, coupon: false })).toEqual({ ok: false, reason: "price_changed", priceCents: 15000 });
    expect(checkCalculation({}, p)).toEqual({ ok: false, reason: "coupon_failed" });
  });
  it("the coupon lives until the end of the play date in Amsterdam", () => {
    expect(playDateEnd("2027-01-02T19:30:00", amsterdamToIso)).toBe("2027-01-02T22:59:59.000Z");
    expect(playDateEnd("2027-04-02T19:30:00", amsterdamToIso)).toBe("2027-04-02T21:59:59.000Z");
  });
});

// ---- the sale ----

function setup(results: PaymentResult[] = [], opts: { startFails?: string } = {}) {
  const store = new Map<string, Sale>();
  const log: SaleLog = {
    create: async (s) => void store.set(s.id, structuredClone(s)),
    update: async (s) => void store.set(s.id, structuredClone(s)),
    get: async (id) => structuredClone(store.get(id) ?? null),
    findByClientSaleId: async (c) => structuredClone([...store.values()].find((s) => s.clientSaleId === c) ?? null),
    openRounds: async (before) => [...store.values()].filter((s) => s.round && s.createdAt < before && (["paying", "paid"].includes(s.status) || (s.status === "failed" && !s.round.releasedAt))).map((s) => structuredClone(s)),
  };
  const solo = { started: 0, cancelled: 0 };
  let n = 0;
  const svc = createSaleService({
    freshCatalogue: async () => buildCatalogue(demoStock(), { source: "demo" }),
    payment: {
      name: "demo",
      startCheckout: async (r) => {
        solo.started++;
        if (opts.startFails) throw new Error(opts.startFails);
        return { checkoutId: `co-${r.attempt}` };
      },
      getResult: async () => results.shift() ?? { status: "pending" },
      cancel: async () => void solo.cancelled++,
    },
    orders: quinbookOrderBooker,
    rounds: quinbookRoundBooker,
    log,
    guests: { emailFor: async (r) => (r === "g1" ? "guest@example.com" : null), customerFor: async () => 4242 },
    bookings: async () => null,
    newId: () => `sale-${++n}`,
    tipsEnabled: true,
  });
  return { svc, solo, store };
}
const line = (o: object = {}) => ({ type: "round" as const, slotId: 11, start: "2027-01-02T19:30:00", players: 4, priceCents: 13600, ...o });
const req = (o: object = {}) => ({ hostId: host.id, location: "beurs" as const, clientSaleId: "c1", lines: [line()], recipient: { type: "guest" as const, guestRef: "g1" }, readerId: "rdr-1", ...o });
const paid = (cents = 13600): PaymentResult => ({ status: "successful", transactionCode: "TX1", transactionId: "id1", amountCents: cents, tipCents: 0 });
const declined: PaymentResult = { status: "failed", reason: "declined" };
const later = (min: number) => vi.setSystemTime(new Date(NOW.getTime() + min * 60_000));
const order = () => qb.orders.get(9000)!;

describe("booking and paying a round", () => {
  it("books first with a one-time coupon, then charges, then records the payment and mails the guest", async () => {
    const { svc, solo } = setup([paid()]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(writes()).toEqual(["POST /v1/Coupons/discount", "POST /v2/order/cart/items", "POST /v2/order/cart/55/coupons", "POST /v2/order/cart/55/checkout"]);
    expect(qb.coupons.get(700)!.body).toMatchObject({ discountPercentage: 15, availableCount: 1, oncePerOrder: true, validUntil: "2027-01-02T22:59:59.000Z", alias: `BEURS-${r.sale.id}` });
    expect(qb.cart).toEqual({ iSku: 214767, quantity: 4, iEvent: 12943, iEventSlot: 11, slotStart: "2027-01-02T19:30:00", slotEnd: "2027-01-02T20:30:00" });
    expect(order()).toMatchObject({ customer: { iCustomer: 4242 }, paymentHandler: "onsite", silent: true }); // no mail before the payment
    expect(solo.started).toBe(1);
    const s = (await svc.poll(r.sale.id))!;
    expect(s).toMatchObject({ status: "booked", order: { orderId: 9000, orderNumber: "Q-9000" }, round: { mail: "sent" } });
    expect(order().payments).toEqual([{ amount: 136, paymentHandler: "sumup", reference: "TX1" }]);
    expect(writes().slice(4)).toEqual(["POST /v2/order/9000/payments", "PATCH /v2/order/9000/flags", "POST /v2/order/9000/resend-confirmation"]);
    expect(qb.coupons.get(700)!.disabled).toBe(false); // the discount must survive adding players later
    expect(toOsRows(s).lines[0]).toMatchObject({ product_id: "room:12943", product_name: "The Architect", category_id: "round_today", unit_price_paid_cents: 13600, vat_rate_bps: 900 });
  });

  it("another day counts as a next visit; a slot with its own discount gets no coupon", async () => {
    qb.slots = [slot({ start: "2027-01-05T19:30:00", end: "2027-01-05T20:30:00", priceAdjustment: own10 })];
    shifts.list = [{ layer: "Architect", from: "2027-01-05T12:00:00", to: "2027-01-05T23:00:00" }];
    const { svc } = setup([paid(14400)]);
    const r = await svc.start(req({ lines: [line({ start: "2027-01-05T19:30:00", priceCents: 14400 })] }));
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.lines[0].category).toBe("next_visit");
    expect(qb.coupons.size).toBe(0);
    expect((await svc.poll(r.sale.id))!.status).toBe("booked");
    expect(order().totalPayed).toBe(144);
  });

  it("cancel on the tablet: order cancelled, coupon off, nothing charged", async () => {
    const { svc } = setup([{ status: "failed", reason: "cancelled" } as PaymentResult]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    const s = (await svc.cancel(r.sale.id))!;
    expect(s).toMatchObject({ status: "failed", lastError: "cancelled" });
    expect(s.round!.releasedAt).toBeTruthy();
    expect(order().cancelled).toBe(true);
    expect(qb.coupons.get(700)!.disabled).toBe(true);
    const before = writes().length;
    await svc.poll(r.sale.id);
    expect(writes()).toHaveLength(before); // once
  });

  it("keeps the slot during a declined card and gives it back after the last try", async () => {
    const { svc } = setup([declined, declined, declined]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    expect((await svc.poll(r.sale.id))!.status).toBe("paying");
    expect(order().cancelled).toBe(false);
    await svc.poll(r.sale.id);
    expect((await svc.poll(r.sale.id))!.status).toBe("failed");
    expect(order().cancelled).toBe(true);
  });

  it("Solo refuses the amount: undone at once", async () => {
    const { svc } = setup([], { startFails: "boom" });
    await expect(svc.start(req())).rejects.toThrow("boom");
    expect(order().cancelled).toBe(true);
    expect(qb.coupons.get(700)!.disabled).toBe(true);
  });

  it("just taken: slot_gone, no order, the coupon is off, the Solo stays dark", async () => {
    qb.hook = (c) => {
      if (!c.path.endsWith("/checkout")) return;
      qb.slots = [slot({ isAvailable: false })];
      throw new FakeError(409);
    };
    const { svc, solo, store } = setup();
    expect(await svc.start(req())).toMatchObject({ ok: false, error: "round_failed", reason: "slot_gone" });
    expect(solo.started).toBe(0);
    expect(qb.orders.size).toBe(0);
    expect(qb.coupons.get(700)!.disabled).toBe(true);
    expect(writes()).toContain("DELETE /v2/order/cart/55");
    expect([...store.values()][0].round!.releasedAt).toBeTruthy();
  });

  it("coupon refused: no order; a discount that appeared on the slot: the new price is shown", async () => {
    qb.couponError = -400;
    const a = setup();
    expect(await a.svc.start(req())).toMatchObject({ error: "round_failed", reason: "coupon_failed" });
    qb.couponError = null;
    qb.hook = (c) => {
      if (c.path === "/v2/order/cart/items") qb.slots = [slot({ priceAdjustment: own10 })];
    };
    const b = setup();
    expect(await b.svc.start(req({ clientSaleId: "c2" }))).toMatchObject({ error: "round_failed", reason: "price_changed", priceCents: 14400 });
    expect(qb.orders.size).toBe(0);
    expect(a.solo.started + b.solo.started).toBe(0);
    expect([...qb.coupons.values()].every((c) => c.disabled)).toBe(true);
  });

  it("refuses before any write: price, host, players, roster, mix with products, no guest, switched off", async () => {
    const { svc } = setup();
    const why = async (o: object) => {
      const r = await svc.start(req(o));
      return r.ok ? "ok" : r.error === "quote_failed" ? (r.problems![0] as { why?: string }).why ?? r.problems![0].reason : r.error === "not_bookable" ? r.reason : r.error;
    };
    expect(await why({ lines: [line({ priceCents: 1 })] })).toBe("price_changed");
    expect(await why({ lines: [line({ players: 7 })] })).toBe("players");
    expect(await why({ lines: [line({ start: "2027-01-02T21:00:00" })] })).toBe("slot_gone");
    expect(await why({ lines: [line(), { itemId: 1, qty: 1, priceCents: 100 }] })).toBe("round_mixed");
    expect(await why({ lines: [line(), line({ slotId: 12 })] })).toBe("round_mixed");
    expect(await why({ recipient: undefined })).toBe("recipient_required");
    shifts.list = [];
    clearRoundsCache();
    expect(await why({})).toBe("no_host");
    shifts.down = true;
    clearRoundsCache();
    expect(await why({})).toBe("roster_unavailable");
    vi.stubEnv("CRON_SECRET", ""); // no clean-up possible: route 2 stays off
    expect(await why({})).toBe("round_not_bookable");
    expect(writes()).toEqual([]);
  });

  it("a payment answer that got lost is not recorded twice; a failed mail does not undo the sale", async () => {
    let first = true;
    qb.hook = (c) => {
      if (c.path.endsWith("/payments") && first) return (first = false), "after";
      if (c.path.endsWith("/resend-confirmation")) throw new FakeError(500);
    };
    const { svc } = setup([paid()]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    expect(await svc.poll(r.sale.id)).toMatchObject({ status: "booked", round: { mail: "failed" } });
    expect(order().payments).toHaveLength(1);
  });

  it("paid but Quinbook keeps failing: needs a person, never cancelled", async () => {
    qb.hook = (c) => {
      if (c.path.endsWith("/payments")) throw new FakeError(500);
    };
    const { svc } = setup([paid()]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    expect((await svc.poll(r.sale.id))!.status).toBe("needs_repair");
    later(60);
    expect(await svc.sweepRounds()).toMatchObject({ seen: 0 });
    expect(order().cancelled).toBe(false);
    expect(qb.coupons.get(700)!.disabled).toBe(false);
  }, 15_000);

  it("the test host books on the TEST contact and never mails the chosen guest", async () => {
    const { svc } = setup([paid()]);
    const r = await svc.start(req({ hostId: testHost.id }));
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(order()).toMatchObject({ customer: { iCustomer: 6736797 }, internalInfo: expect.stringMatching(/^TEST /) });
    expect(r.sale.recipientEmail).toBeNull();
    expect(toOsRows(r.sale).lines[0].category_id).toBe("test");
  });
});

describe("the sweep (P9)", () => {
  it("leaves a sale alone for 15 minutes, then cancels an unpaid one", async () => {
    const { svc } = setup([{ status: "pending" }, { status: "failed", reason: "cancelled" } as PaymentResult]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    later(14);
    expect(await svc.sweepRounds()).toMatchObject({ seen: 0 });
    later(16);
    expect(await svc.sweepRounds()).toEqual({ seen: 1, booked: 0, released: 0, open: 1 }); // SumUp still pending
    expect(order().cancelled).toBe(false);
    later(21);
    expect(await svc.sweepRounds()).toEqual({ seen: 1, booked: 0, released: 1, open: 0 });
    expect(order().cancelled).toBe(true);
    expect(await svc.sweepRounds()).toMatchObject({ seen: 0 });
  });

  it("SumUp never answers with a result: given up after 30 minutes", async () => {
    const { svc } = setup();
    await svc.start(req());
    later(31);
    expect(await svc.sweepRounds()).toMatchObject({ released: 1 });
    expect(order().cancelled).toBe(true);
  });

  it("a guest who did pay gets the booking", async () => {
    const { svc } = setup([paid()]);
    await svc.start(req());
    later(16);
    expect(await svc.sweepRounds()).toMatchObject({ booked: 1 });
    expect(order()).toMatchObject({ cancelled: false, totalPayed: 136 });
  });

  it("the checkout answer got lost: finds the order by the sale id and cancels it", async () => {
    qb.hook = (c) => (c.path.endsWith("/checkout") ? "after" : undefined);
    const { svc, store, solo } = setup();
    // The release that follows at once already finds it on the order list.
    expect(await svc.start(req())).toMatchObject({ error: "round_failed", reason: "failed" });
    expect(solo.started).toBe(0);
    expect(order().cancelled).toBe(true);
    expect([...store.values()][0].round).toMatchObject({ orderId: 9000 });
  });

  it("Quinbook down during the clean-up: tried again until it is done", async () => {
    const { svc } = setup([{ status: "failed", reason: "cancelled" } as PaymentResult]);
    const r = await svc.start(req());
    if (!r.ok) throw new Error("start");
    qb.hook = (c) => {
      if (c.path.endsWith("/cancel")) throw new FakeError(502);
    };
    expect((await svc.cancel(r.sale.id))!.round!.releasedAt).toBeUndefined();
    later(16);
    expect(await svc.sweepRounds()).toMatchObject({ open: 1 });
    qb.hook = null;
    expect(await svc.sweepRounds()).toMatchObject({ released: 1 });
    expect(order().cancelled).toBe(true);
  });
});

describe("the door", () => {
  it("untrusted lines", () => {
    expect(sanitizeLines([{ type: "round", slotId: "11", start: "x", players: "4", priceCents: 1, iSku: 5, coupon: false }])).toEqual([{ type: "round", slotId: 11, start: "x", players: 4, priceCents: 1 }]);
  });
  it("the schedule needs the exact secret, and no secret means closed", async () => {
    expect(await cronAllowed("Bearer s", "s")).toBe(true);
    for (const [h, s] of [["Bearer x", "s"], [null, "s"], ["Bearer ", ""], ["Bearer undefined", undefined]] as const) expect(await cronAllowed(h, s)).toBe(false);
  });
  it("only GET /api/cron/rounds passes the proxy without an address or device", async () => {
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("DEVICE_GATE_SECRET", "x".repeat(40));
    vi.stubEnv("DEVICE_CODES", "Balie:code-1234");
    vi.stubEnv("ALLOWED_IPS", "203.0.113.1");
    vi.spyOn(console, "info").mockImplementation(() => {});
    const passed = async (method: string, path: string) =>
      (await proxy(new NextRequest(`https://shop.example${path}`, { method, headers: { "x-real-ip": "198.51.100.9", "sec-fetch-site": "same-origin", "content-type": "application/json" } }))).headers.get("x-middleware-next") === "1";
    expect(await passed("GET", "/api/cron/rounds")).toBe(true);
    for (const [m, p] of [["POST", "/api/cron/rounds"], ["GET", "/api/cron/rounds/"], ["GET", "/api/cron"], ["GET", "/api/rounds"]]) expect(await passed(m, p)).toBe(false);
  });
});
