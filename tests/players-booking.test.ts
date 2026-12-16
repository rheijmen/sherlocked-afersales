import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// Players booking after payment (PLAYERS_ENABLED, Rik 2026-12-16). Quinbook mocked: never called live.
type Call = { method: string; path: string; body?: unknown; key?: string };
const calls: Call[] = [];
let idStyle = false;
const q = {
  quantity: 4,
  total: 229, // after the PATCH
  totalPayed: 219,
  checkoutError: [] as unknown[], // thrown by the next checkouts, in order
  paymentError: null as unknown,
  successor: 11896420,
};
vi.mock("@/lib/quinbook/client", async (orig) => {
  const real = await orig<typeof import("@/lib/quinbook/client")>();
  return {
    QuinbookError: real.QuinbookError,
    quinbookGet: async (path: string) => {
      calls.push({ method: "GET", path });
      if (path.endsWith("/calculate")) return { total: q.total };
      const id = Number(path.split("/").pop());
      return {
        iOrder: id,
        orderNumber: `TEST-${id}`,
        totalPayed: q.totalPayed,
        customer: { iCustomer: 6736797 },
        items: [
          { ...(idStyle ? { id: 1 } : { iOrderItem: 1 }), iSku: 214746, quantity: q.quantity, slotStart: idStyle ? "2026-12-16T19:00:00" : "2026-12-16 19:00:00", eventName: "The Alchemist" },
          { ...(idStyle ? { id: 2 } : { iOrderItem: 2 }), iSku: 999, quantity: 1, slotStart: null, eventName: "Fee" },
        ],
      };
    },
    quinbookWrite: async (method: string, path: string, body?: unknown, key?: string) => {
      calls.push({ method, path, body, key });
      if (path.endsWith("/to-cart")) return { iCart: 24379, items: [{ ...(idStyle ? { id: 44029 } : { iCartItem: 44029 }), iSku: 214746, quantity: q.quantity, slotStart: idStyle ? "2026-12-16T19:00:00" : "2026-12-16 19:00:00" }] };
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
import { commitAddPlayers, quinbookErrorCode, successorOf } from "@/lib/quinbook/players";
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
  Object.assign(q, { quantity: 4, total: 229, totalPayed: 219, checkoutError: [], paymentError: null, successor: 11896420 });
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
