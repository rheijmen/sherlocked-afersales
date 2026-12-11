import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BookOrderInput } from "@/lib/order/types";
import type { QuotedLine } from "@/lib/order/quote";

// One cart, one card payment: the new-order part and the Pickup part are booked separately in Quinbook.
const writes: { method: string; path: string; body: unknown }[] = [];
let failPickup = false;
vi.mock("@/lib/quinbook/client", async (orig) => {
  const real = await orig<typeof import("@/lib/quinbook/client")>();
  return {
    ...real,
    quinbookGet: vi.fn(async (path: string) => ({ iOrder: Number(path.split("/").pop()), orderNumber: "N-" + path.split("/").pop() })),
    quinbookWrite: vi.fn(async (method: string, path: string, body: unknown) => {
      writes.push({ method, path, body });
      if (path === "/v2/order/cart/items") return { iCart: 7 };
      if (path.endsWith("/checkout")) return { iOrder: 555 };
      if (failPickup && path === "/v2/order/900003/payments") throw new real.QuinbookError("500", 500, "r", {});
      return {};
    }),
  };
});

const pickup: QuotedLine = { key: "pickup:900003", itemId: 0, sku: 0, qty: 1, priceCents: 2500, creditCents: null, kind: "pickup", category: "pickup", name: "Pickup payment", size: null, taxRate: null, pickupOrder: 900003 };
const tote: QuotedLine = { key: "item:1", itemId: 1, sku: 950050, qty: 1, priceCents: 1000, creditCents: null, kind: "merch", category: "shop", name: "Tote bag", size: null, taxRate: 21 };
const input = (lines: QuotedLine[]): BookOrderInput => ({ saleId: "s1", hostId: "test", location: "beurs", lines, recipientEmail: null, amountCents: lines.reduce((a, l) => a + l.priceCents, 0), transactionCode: "TXP" });

beforeEach(() => {
  writes.length = 0;
  failPickup = false;
});

describe("booking a cart with a Pickup line", () => {
  it("Pickup only: just the payment on that order, no new cart", async () => {
    const { quinbookOrderBooker } = await import("@/lib/quinbook/orders");
    expect(await quinbookOrderBooker.book(input([pickup]))).toEqual({ orderId: 900003, orderNumber: "N-900003" });
    expect(writes).toEqual([{ method: "POST", path: "/v2/order/900003/payments", body: { amount: 25, paymentHandler: "sumup", reference: "TXP" } }]);
  });
  it("mixed: new order for the rest paid with its own share, then the Pickup share on the online order (same SumUp code)", async () => {
    const { quinbookOrderBooker } = await import("@/lib/quinbook/orders");
    expect(await quinbookOrderBooker.book(input([pickup, tote]))).toMatchObject({ orderId: 555 });
    expect(writes.filter((w) => w.path.endsWith("/payments"))).toEqual([
      { method: "POST", path: "/v2/order/555/payments", body: { amount: 10, paymentHandler: "sumup", reference: "TXP" } },
      { method: "POST", path: "/v2/order/900003/payments", body: { amount: 25, paymentHandler: "sumup", reference: "TXP" } },
    ]);
  });
  it("partial failure (card paid, new order booked, Pickup payment refused): an error that says what was done, so the sale becomes a repair case", async () => {
    failPickup = true;
    const { quinbookOrderBooker } = await import("@/lib/quinbook/orders");
    await expect(quinbookOrderBooker.book(input([pickup, tote]))).rejects.toThrow(/pickup payment on order 900003 failed \(new order 555 was booked\)/);
  });
});
