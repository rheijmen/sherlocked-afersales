import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Players booking after payment (PLAYERS_ENABLED, Rik 2026-12-16). Quinbook mocked: never called live.
type Call = { method: string; path: string; body?: unknown; key?: string };
const calls: Call[] = [];
let idStyle = false;
// The real GET /v2/order/{id} line (quinbook stream T7): iEvent and skuName, no event name.
let realLine = false;
const q = {
  day: "2026-12-16",
  quantity: 4,
  total: 229, // after the PATCH
  totalPayed: 219,
  checkoutError: [] as unknown[], // thrown by the next checkouts, in order
  paymentError: null as unknown,
  successor: 11896420,
  orderDiscount: undefined as number | undefined,
  calcDiscount: undefined as number | undefined,
  couponErrors: null as unknown[] | null,
  limits: { minOrder: 2, maxOrder: 6 } as { minOrder: number; maxOrder: number } | "fails" | "none",
};
vi.mock("@/lib/quinbook/client", async (orig) => {
  const real = await orig<typeof import("@/lib/quinbook/client")>();
  return {
    QuinbookError: real.QuinbookError,
    quinbookGet: async (path: string) => {
      calls.push({ method: "GET", path });
      // Real shape (quinbook stream raw responses): totalDiscount top level, couponErrors per line.
      if (path.endsWith("/calculate")) return { items: [{ iCartItem: 44029, couponErrors: q.couponErrors }], coupons: null, subtotal: q.total, totalDiscount: q.calcDiscount ?? 0, taxTotal: 0, totalFee: 0, totalQuantity: 1, total: q.total, currency: "EUR" };
      if (path.startsWith("/v1/slots/event/")) {
        if (q.limits === "fails") throw new real.QuinbookError("down", 503, "rid", null);
        if (q.limits === "none") return { event: { slots: [] } };
        return { event: { slots: [{ ticketPool: { iTicketPool: 1, name: "Weekdays", iSku: realLine ? 214764 : 214746, ...q.limits } }] } };
      }
      const id = Number(path.split("/").pop());
      return {
        iOrder: id,
        orderNumber: `TEST-${id}`,
        totalPayed: q.totalPayed,
        totalDiscount: q.orderDiscount,
        customer: { iCustomer: 6736797 },
        items: [
          realLine
            ? { iOrderItem: 1, iSku: 214764, iEvent: 12943, skuName: "Weekdays", quantity: q.quantity, slotStart: "2026-12-16 19:00:00" }
            : { ...(idStyle ? { id: 1 } : { iOrderItem: 1 }), iSku: 214746, iEvent: 14287, quantity: q.quantity, slotStart: `${q.day}${idStyle ? "T" : " "}19:00:00`, eventName: "The Alchemist" },
          { ...(idStyle ? { id: 2 } : { iOrderItem: 2 }), iSku: 999, quantity: 1, slotStart: null, eventName: "Fee" },
        ],
      };
    },
    quinbookWrite: async (method: string, path: string, body?: unknown, key?: string) => {
      calls.push({ method, path, body, key });
      if (path.endsWith("/to-cart")) return { iCart: 24379, items: [{ ...(idStyle ? { id: 44029 } : { iCartItem: 44029 }), iSku: realLine ? 214764 : 214746, quantity: q.quantity, slotStart: `${q.day}${idStyle ? "T" : " "}19:00:00` }] };
      if (path.endsWith("/checkout")) {
        const e = q.checkoutError.shift();
        if (e) throw e;
        return { iOrder: q.successor };
      }
      if (path.endsWith("/payments") && q.paymentError) throw q.paymentError;
      return {};
    },
  };
});

import { QuinbookError } from "@/lib/quinbook/client";
import { amsterdamToIso } from "@/lib/quinbook/bookings";
import { calculateAddPlayers, commitAddPlayers, quinbookErrorCode, roomNameOf, successorOf } from "@/lib/quinbook/players";
import { clearRoomLimitsCache, limitsFromEvent } from "@/lib/quinbook/room-limits";
import { DISCOUNT_LOST_MESSAGE, discountLost } from "@/lib/quinbook/players-pure";
import { playersRefusal, quinbookOrderBooker } from "@/lib/quinbook/orders";
import { parseLiveRef } from "@/lib/order/live-ref";
import type { QuotedLine } from "@/lib/order/quote";

const startMinutes = Date.parse(amsterdamToIso("2026-12-16 19:00:00")!) / 60000;
const ref = `qb-11895826-2-${startMinutes}`;
const playersLine = { key: `players:${ref}`, itemId: 0, sku: 0, qty: 1, priceCents: 1000, creditCents: null, kind: "players", category: "players", name: "+1 player The Alchemist", size: null, taxRate: 9, booking: { ref, room: "The Alchemist", from: 4, to: 5 } } as unknown as QuotedLine;
const merchLine = { ...playersLine, key: "item:2", itemId: 2, sku: 111, kind: "merch", booking: undefined } as unknown as QuotedLine;
const tipLine = { ...playersLine, key: "tip", kind: "tip", booking: undefined } as unknown as QuotedLine;
const input = { saleId: "s-1", hostId: "h1", location: "beurs" as const, device: "Beurs 1", lines: [playersLine], recipientEmail: null, amountCents: 1000, transactionCode: "TX123" };

beforeEach(() => {
  vi.stubEnv("ORDERS_ENABLED", "1");
  vi.stubEnv("PLAYERS_ENABLED", "1");
});
afterEach(() => {
  vi.unstubAllEnvs();
  calls.length = 0;
  idStyle = false;
  realLine = false;
  Object.assign(q, { day: "2026-12-16", quantity: 4, total: 229, totalPayed: 219, checkoutError: [], paymentError: null, successor: 11896420, orderDiscount: undefined, calcDiscount: undefined, couponErrors: null, limits: { minOrder: 2, maxOrder: 6 } });
  clearRoomLimitsCache();
});
const writes = () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);

describe("switch and refusals (before the Solo)", () => {
  it("off by default: players_not_bookable, and the booker says not bookable", () => {
    vi.stubEnv("PLAYERS_ENABLED", "");
    expect(playersRefusal([{ kind: "players" }])).toBe("players_not_bookable");
    expect(quinbookOrderBooker.playersBookable).toBe(false);
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [playersLine] })).toBe("players_not_bookable");
  });
  it("on: one players line alone (a tip is fine) is bookable", () => {
    expect(quinbookOrderBooker.playersBookable).toBe(true);
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [playersLine] })).toBeNull();
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [playersLine, tipLine] })).toBeNull();
  });
  it("on: mixed with merch or a second booking is refused", () => {
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [playersLine, merchLine] })).toBe("players_mixed");
    expect(playersRefusal([{ kind: "players" }, { kind: "players" }])).toBe("players_mixed");
  });
  it("sales without players are untouched", () => {
    expect(playersRefusal([{ kind: "merch" }], {})).toBeNull();
  });
});

describe("live refs", () => {
  it("today's-bookings ref (order, room index, slot start) and the older forms", () => {
    expect(parseLiveRef("qb-11895826-2-29435160")).toEqual({ iOrder: 11895826, iOrderItem: null, startMinutes: 29435160 });
    expect(parseLiveRef("qb-100-7")).toEqual({ iOrder: 100, iOrderItem: 7, startMinutes: null });
    expect(parseLiveRef("qb-100")).toEqual({ iOrder: 100, iOrderItem: null, startMinutes: null });
    expect(parseLiveRef("demo-1")).toBeNull();
  });
});

describe("book() after payment", () => {
  it("rebuilds the cart, checks the price, adopts silently, records the SumUp payment on the successor", async () => {
    const out = await quinbookOrderBooker.book(input);
    expect(out).toEqual({ orderId: 11896420, orderNumber: "TEST-11896420" });
    expect(writes()).toEqual([
      "POST /v2/order/11895826/to-cart",
      "PATCH /v2/order/cart/24379/items/44029",
      "POST /v2/order/cart/24379/checkout",
      "POST /v2/order/11896420/payments",
    ]);
    expect(calls.find((c) => c.path.endsWith("/to-cart"))!.body).toEqual({}); // empty JSON body, as proven live
    expect(calls.find((c) => c.method === "PATCH")!.body).toEqual({ quantity: 5 });
    const checkout = calls.find((c) => c.path.endsWith("/checkout"))!;
    expect(checkout.body).toMatchObject({ iOrder: 11895826, customer: { iCustomer: 6736797 }, silent: true });
    expect((checkout.body as { internalInfo: string }).internalInfo).toBe('aftersales players +1 (4 -> 5) host h1 sale=s-1 location=beurs device="Beurs 1" sumup=TX123');
    expect(calls.find((c) => c.path.endsWith("/payments"))).toMatchObject({ body: { amount: 10, paymentHandler: "sumup", reference: "TX123" }, key: "payment-s-1" });
  });

  it("line ids named id instead of iCartItem / iOrderItem, ISO slot start (live 2026-12-16)", async () => {
    idStyle = true;
    const out = await quinbookOrderBooker.book(input);
    expect(out.orderId).toBe(11896420);
    expect(writes()).toContain("PATCH /v2/order/cart/24379/items/44029");
  });

  it("price changed since the quote: cart deleted, nothing adopted, error names the ids", async () => {
    q.total = 239;
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow("players: price changed (paid 1000, Quinbook now 2000 cents), nothing booked; order 11895826 cart 24379 sumup TX123");
    expect(writes()).toEqual(["POST /v2/order/11895826/to-cart", "PATCH /v2/order/cart/24379/items/44029", "DELETE /v2/order/cart/24379"]);
  });

  it("player count changed since the quote: refused before any cart", async () => {
    q.quantity = 5;
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow(/Booking changed: 5 players now, 4 when quoted/);
    expect(writes()).toEqual([]);
  });

  it("409 V2_ORDER_CHANGED: follows the successor once and rebuilds the cart", async () => {
    q.checkoutError = [new QuinbookError("changed", 409, "rid", { code: "V2_ORDER_CHANGED", details: { successorOrder: 11896000 } })];
    const out = await quinbookOrderBooker.book(input);
    expect(out.orderId).toBe(11896420);
    expect(writes()).toEqual([
      "POST /v2/order/11895826/to-cart",
      "PATCH /v2/order/cart/24379/items/44029",
      "POST /v2/order/cart/24379/checkout",
      "DELETE /v2/order/cart/24379",
      "POST /v2/order/11896000/to-cart",
      "PATCH /v2/order/cart/24379/items/44029",
      "POST /v2/order/cart/24379/checkout",
      "POST /v2/order/11896420/payments",
    ]);
    expect(calls.filter((c) => c.path.endsWith("/checkout")).map((c) => c.key)).toEqual(["players-checkout-s-1-0", "players-checkout-s-1-1"]);
  });

  it("ERR_9999 twice: one rebuild, then stop (no blind retry)", async () => {
    const e = () => new QuinbookError("boom", 500, "rid", { code: "ERR_9999" });
    q.checkoutError = [e(), e()];
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow("players: checkout failed (ERR_9999), nothing booked; order 11895826 cart 24379 sumup TX123");
    expect(calls.filter((c) => c.path.endsWith("/checkout"))).toHaveLength(2);
    expect(writes().filter((w) => w.startsWith("DELETE"))).toHaveLength(2);
  });

  it("other checkout errors are not retried", async () => {
    q.checkoutError = [new QuinbookError("bad", 422, "rid", { code: "V2_VALIDATION" })];
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow("players: checkout failed (V2_VALIDATION)");
    expect(calls.filter((c) => c.path.endsWith("/checkout"))).toHaveLength(1);
  });

  it("adopted but the payment write fails: error names successor, cart and SumUp code (needs_repair)", async () => {
    q.paymentError = new QuinbookError("down", 503, "rid", null);
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow("players: booked as order 11896420 but payment not recorded (HTTP 503); order 11895826 cart 24379 sumup TX123");
  });

  it("room max is enforced again at booking time", async () => {
    q.quantity = 6; // Alchemist max 6
    const line = { ...playersLine, booking: { ...playersLine.booking!, from: 6, to: 7 } } as QuotedLine;
    await expect(quinbookOrderBooker.book({ ...input, lines: [line] })).rejects.toThrow(/Maximum 6 players/);
    expect(writes()).toEqual([]);
  });

  it("refused when the switch is off, even if a sale got this far", async () => {
    vi.stubEnv("PLAYERS_ENABLED", "0");
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow("players: refused (players_not_bookable), nothing booked; sumup TX123");
    expect(calls).toEqual([]);
  });
});

describe("helpers", () => {
  it("error code and successor", () => {
    expect(quinbookErrorCode(new QuinbookError("x", 500, null, { code: "ERR_9999" }))).toBe("ERR_9999");
    expect(quinbookErrorCode(new QuinbookError("x", 500, null, { error: { code: "E" } }))).toBe("E");
    expect(quinbookErrorCode(new Error("x"))).toBeNull();
    expect(successorOf(new QuinbookError("x", 409, null, { details: { successorOrder: "123" } }))).toBe(123);
    expect(successorOf(new QuinbookError("x", 500, null, { details: { successorOrder: 123 } }))).toBeNull();
  });
  it("commitAddPlayers with nothing to pay records no payment", async () => {
    q.total = 219;
    const out = await commitAddPlayers({ iOrder: 11895826, iOrderItem: 1, add: 1, from: 4, expectedCents: 0, saleId: "s-2", hostId: "h1", location: "beurs", transactionCode: null });
    expect(out.orderId).toBe(11896420);
    expect(writes().some((w) => w.endsWith("/payments"))).toBe(false);
  });
});

// Quinbook stream T5 (2026-12-29): a booking's disabled coupon is dropped by to-cart without an error,
// so the delta would charge back the discount (3 players at 15% off + 1: 32.35 instead of 8.50).
describe("never charge back a booking's discount", () => {
  it("pure rule", () => {
    expect(discountLost({}, {})).toMatchObject({ lost: false });
    expect(discountLost({ totalDiscount: 0 }, { totalDiscount: 0 })).toMatchObject({ lost: false });
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 23.85 })).toMatchObject({ lost: false }); // kept (15% of more players)
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 22.35 })).toMatchObject({ lost: false }); // fixed amount kept
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 0 })).toMatchObject({ lost: true, orderDiscount: 22.35, cartDiscount: 0 });
    expect(discountLost({ totalDiscount: "22.35" }, {})).toMatchObject({ lost: true }); // dropped field
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 10 })).toMatchObject({ lost: true });
    // Coupon applies (T5 enabled): discount carried, no line errors.
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 23.85, items: [{ couponErrors: null }] })).toMatchObject({ lost: false, couponErrors: 0 });
    // Silently dropped (T5 disabled): total 159, totalDiscount 0, coupons null, line errors null.
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 0, items: [{ couponErrors: null }] })).toMatchObject({ lost: true, couponErrors: 0 });
    // On the cart but refused: line error 2 (used up) or 64 (other customer).
    expect(discountLost({ totalDiscount: 22.35 }, { totalDiscount: 23.85, items: [{ couponErrors: [{ iCoupon: 4627846, error: 2 }] }] })).toMatchObject({ lost: true, couponErrors: 1, errorCodes: [2] });
    expect(discountLost({}, { totalDiscount: 0, items: [{ couponErrors: null }, { couponErrors: [{ iCoupon: 1, error: 64 }] }] })).toMatchObject({ lost: true, errorCodes: [64] });
    // A top-level couponErrors field does not exist on calculate: it is ignored.
    expect(discountLost({}, { totalDiscount: 0, couponErrors: [{ error: 2 }] } as never)).toMatchObject({ lost: false });
  });

  it("no discount on the booking: unchanged (booked and paid as before)", async () => {
    const out = await quinbookOrderBooker.book(input);
    expect(out.orderId).toBe(11896420);
  });

  it("discount kept by the cart (T5 coupon enabled: 126.65 paid, 135.15 for 4): allowed", async () => {
    Object.assign(q, { quantity: 3, totalPayed: 126.65, total: 135.15, orderDiscount: 22.35, calcDiscount: 23.85 });
    const d = await calculateAddPlayers({ iOrder: 12038470, iOrderItem: 1, add: 1 });
    expect(d.deltaCents).toBe(850);
    expect(writes()).toEqual(["POST /v2/order/12038470/to-cart", "PATCH /v2/order/cart/24379/items/44029", "DELETE /v2/order/cart/24379"]);
  });

  it("discount dropped (T5 coupon disabled: 159.00, no discount): preview blocked, cart deleted, nothing charged", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(q, { quantity: 3, totalPayed: 126.65, total: 159, orderDiscount: 22.35, calcDiscount: 0 });
    await expect(calculateAddPlayers({ iOrder: 12038470, iOrderItem: 1, add: 1 })).rejects.toMatchObject({ code: "DISCOUNT_LOST", message: DISCOUNT_LOST_MESSAGE });
    expect(writes()).toEqual(["POST /v2/order/12038470/to-cart", "PATCH /v2/order/cart/24379/items/44029", "DELETE /v2/order/cart/24379"]);
    expect(warn).toHaveBeenCalledWith("players: blocked, the booking's discount would be lost", expect.objectContaining({ iOrder: 12038470, orderDiscount: 22.35, cartDiscount: 0 }));
    warn.mockRestore();
  });

  it("coupon on the cart but refused (line error 2): blocked before any payment", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(q, { quantity: 3, totalPayed: 126.65, total: 135.15, orderDiscount: 22.35, calcDiscount: 23.85, couponErrors: [{ iCoupon: 4627846, error: 2 }] });
    await expect(calculateAddPlayers({ iOrder: 12038470, iOrderItem: 1, add: 1 })).rejects.toMatchObject({ code: "DISCOUNT_LOST" });
    expect(warn).toHaveBeenCalledWith("players: blocked, the booking's discount would be lost", expect.objectContaining({ couponErrors: 1, errorCodes: [2] }));
    expect(writes()).toContain("DELETE /v2/order/cart/24379");
    warn.mockRestore();
  });

  it("discount smaller: blocked at commit too, before checkout and payment", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(q, { orderDiscount: 30, calcDiscount: 12 });
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow(/Spelers toevoegen kan niet bij deze boeking/);
    expect(writes().some((w) => w.endsWith("/checkout") || w.endsWith("/payments"))).toBe(false);
    expect(writes()).toContain("DELETE /v2/order/cart/24379");
    warn.mockRestore();
  });

  it("the tablet's quote gets the one host line (reason blocked)", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(q, { quantity: 4, orderDiscount: 22.35, calcDiscount: 0 });
    const { livePlayersQuote } = await import("@/lib/order/pricing");
    expect(await livePlayersQuote(ref, 1)).toEqual({ ok: false, reason: "blocked", max: null, message: DISCOUNT_LOST_MESSAGE });
    warn.mockRestore();
  });
});

// Quinbook stream T7 (2026-12-29): the server-side player maximum never fired, because the order line
// has no event name (only iEvent and skuName) and the room could not be resolved.
describe("room from iEvent: the server-side player maximum", () => {
  it("maps the four room events; a name on the line is only the fallback", () => {
    expect(roomNameOf({ iEvent: 12943 })).toBe("The Architect");
    expect(roomNameOf({ iEvent: "12770" })).toBe("The Vault");
    expect(roomNameOf({ iEvent: 14287 })).toBe("The Alchemist");
    expect(roomNameOf({ iEvent: 21097 })).toBe("Sherlock's Brain Fog");
    expect(roomNameOf({ iEvent: 999, eventName: "The Vault" })).toBe("The Vault");
    expect(roomNameOf({ name: "The Alchemist" })).toBe("The Alchemist");
    expect(roomNameOf({})).toBeNull();
  });
  it("real order line, Architect at 6: adding one is ROOM_FULL before any cart", async () => {
    realLine = true;
    q.quantity = 6;
    await expect(calculateAddPlayers({ iOrder: 12041377, iOrderItem: 1, add: 1 })).rejects.toMatchObject({ code: "ROOM_FULL", message: "Maximum 6 players for The Architect." });
    expect(writes()).toEqual([]);
  });
  it("real order line, Architect at 3: allowed, and the maximum comes back to the tablet", async () => {
    realLine = true;
    Object.assign(q, { quantity: 3, totalPayed: 126.65, total: 135.15 });
    const d = await calculateAddPlayers({ iOrder: 12041377, iOrderItem: 1, add: 1 });
    expect(d.max).toBe(6);
  });
  it("the tablet's quote says over_max", async () => {
    realLine = true;
    q.quantity = 6;
    const { livePlayersQuote } = await import("@/lib/order/pricing");
    expect(await livePlayersQuote("qb-12041377-1", 1)).toMatchObject({ ok: false, reason: "over_max", max: 6 });
  });
});

// Rik, 2026-12-30: Quinbook is the only source of the player limits; The Alchemist is 2-6 there.
describe("player limits from Quinbook", () => {
  const quote = (add: number) => calculateAddPlayers({ iOrder: 11895826, iOrderItem: 1, add });

  it.each([2, 3])("an Alchemist booking of %i players can get one more", async (from) => {
    q.quantity = from;
    expect(await quote(1)).toMatchObject({ currentQty: from, newQty: from + 1, max: 6 });
    expect(calls.map((c) => c.path)).toContain("/v1/slots/event/14287/16-12-2026");
  });
  it("up to the maximum is fine, one over is refused before any cart", async () => {
    q.quantity = 5;
    expect(await quote(1)).toMatchObject({ newQty: 6, max: 6 });
    calls.length = 0;
    await expect(quote(2)).rejects.toMatchObject({ code: "ROOM_FULL", max: 6 });
    expect(writes()).toEqual([]);
  });
  it("a new maximum in Quinbook counts without a code change", async () => {
    q.limits = { minOrder: 2, maxOrder: 5 };
    q.quantity = 5;
    await expect(quote(1)).rejects.toMatchObject({ code: "ROOM_FULL", max: 5 });
  });
  it("a rescheduled booking of 2 is checked on its new day", async () => {
    Object.assign(q, { quantity: 2, day: "2026-12-19" });
    expect(await quote(1)).toMatchObject({ currentQty: 2, newQty: 3, max: 6 });
    expect(calls.map((c) => c.path)).toContain("/v1/slots/event/14287/19-12-2026");
  });
  it.each(["fails", "none"] as const)("limits read %s: no quote, nothing opened in Quinbook", async (how) => {
    q.limits = how;
    await expect(quote(1)).rejects.toMatchObject({ code: "LIMITS_UNKNOWN" });
    const { livePlayersQuote } = await import("@/lib/order/pricing");
    expect(await livePlayersQuote("qb-11895826-1", 1)).toMatchObject({ ok: false, reason: "unavailable" });
    expect(writes()).toEqual([]);
  });
  it("limits read fails after the payment: the paid sale is still booked", async () => {
    q.limits = "fails";
    expect((await quinbookOrderBooker.book(input)).orderId).toBe(11896420);
  });
  it("picks the booking's own pool, else the day's pool, never an OLD one", () => {
    const pool = (name: string, iSku: number, minOrder: number, maxOrder: number) => ({ iTicketPool: iSku, name, iSku, minOrder, maxOrder });
    const body = { event: { slots: [{ ticketPool: null }, { ticketPool: pool("Weekends / Holidays", 2, 2, 6) }], additionalTicketpools: [pool("Weekdays", 1, 2, 5), pool("OLD - Regular", 3, 3, 4)] } };
    expect(limitsFromEvent(body, 1)).toEqual({ min: 2, max: 5 });
    expect(limitsFromEvent(body, 2)).toEqual({ min: 2, max: 6 });
    expect(limitsFromEvent(body, 3)).toEqual({ min: 2, max: 6 });
    expect(limitsFromEvent(null, 1)).toBeNull();
  });
});
