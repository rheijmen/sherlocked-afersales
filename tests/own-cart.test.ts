import { beforeEach, describe, expect, it, vi } from "vitest";

// A Quinbook that behaves as the live one (2026-12-31): adding without iCart uses the most recent open cart.
type Line = { iCartItem: number; iSku: number; quantity: number };
const qb = vi.hoisted(() => ({
  carts: new Map<number, { items: { iCartItem: number; iSku: number; quantity: number }[]; modifiedAt: string }>(),
  orders: [] as { items: unknown[]; info: string }[],
  next: 1,
  delay: 0,
  now: "",
  checkoutError: 0,
}));

vi.mock("@/lib/quinbook/client", () => {
  class QuinbookError extends Error {
    constructor(message: string, public status: number, public body: unknown = null) {
      super(message);
    }
  }
  const tick = () => new Promise((r) => setTimeout(r, qb.delay));
  const show = (id: number) => ({ iCart: id, modifiedAt: qb.carts.get(id)!.modifiedAt, items: structuredClone(qb.carts.get(id)!.items) });
  const need = (id: number) => {
    if (!qb.carts.has(id)) throw new QuinbookError("no cart", 404);
    return qb.carts.get(id)!;
  };
  return {
    QuinbookError,
    quinbookGet: async (path: string) => {
      await tick();
      if (path === "/v2/order/cart") return [...qb.carts.keys()].map(show);
      const c = /^\/v2\/order\/cart\/(\d+)$/.exec(path);
      if (c) {
        need(Number(c[1]));
        return show(Number(c[1]));
      }
      return { iOrder: 1, orderNumber: "Q-1" };
    },
    quinbookWrite: async (method: string, path: string, body?: { iCart?: number; iSku: number; quantity: number; internalInfo?: string }) => {
      await tick();
      if (path === "/v2/order/cart/items") {
        const id = body!.iCart ?? [...qb.carts.keys()].at(-1) ?? qb.next++;
        if (!qb.carts.has(id)) qb.carts.set(id, { items: [], modifiedAt: qb.now });
        qb.carts.get(id)!.items.push({ iCartItem: 1000 + qb.next++, iSku: body!.iSku, quantity: body!.quantity });
        return show(id);
      }
      const item = /cart\/(\d+)\/items\/(\d+)$/.exec(path);
      if (item && method === "DELETE") {
        const cart = need(Number(item[1]));
        cart.items = cart.items.filter((l) => l.iCartItem !== Number(item[2]));
        return {};
      }
      const checkout = /cart\/(\d+)\/checkout$/.exec(path);
      if (checkout) {
        if (qb.checkoutError) throw new QuinbookError("checkout", qb.checkoutError);
        qb.orders.push({ items: need(Number(checkout[1])).items.map((l) => l.iSku), info: body!.internalInfo ?? "" });
        qb.carts.delete(Number(checkout[1]));
        return { iOrder: qb.orders.length };
      }
      const cart = /cart\/(\d+)$/.exec(path);
      if (cart && method === "DELETE") return need(Number(cart[1])), qb.carts.delete(Number(cart[1])), {};
      return {};
    },
  };
});

import { quinbookOrderBooker } from "@/lib/quinbook/orders";
import { assertOwnCart, openOwnCart, withCartLock } from "@/lib/quinbook/own-cart";

const noWait = () => new Promise<void>((r) => setTimeout(r, 2));
const book = (saleId: string, ...skus: number[]) =>
  quinbookOrderBooker.book({
    saleId,
    hostId: "test",
    location: "beurs",
    recipientEmail: null,
    recipientName: null,
    lines: skus.map((sku) => ({ kind: "merch", sku, qty: 1, name: `item ${sku}`, priceCents: 1000 })),
    amountCents: 1000 * skus.length,
    transactionCode: `T-${saleId}`,
  } as unknown as Parameters<typeof quinbookOrderBooker.book>[0]);

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  qb.carts.clear();
  Object.assign(qb, { orders: [], next: 1, delay: 0, now: new Date().toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T"), checkoutError: 0 });
});

describe("every sale its own cart", () => {
  it("two sales at the same moment give two orders, each with its own items", async () => {
    qb.delay = 1;
    await Promise.all([book("a", 1, 2), book("b", 3)]);
    expect(qb.orders.map((o) => o.items)).toEqual([[1, 2], [3]]);
    expect(qb.carts.size).toBe(0);
  });

  it("without the queue: takes its line out of the other cart and waits for its own", async () => {
    const other = await openOwnCart({ iSku: 1, quantity: 1 });
    let waits = 0;
    const mine = await openOwnCart({ iSku: 1, quantity: 1 }, async () => {
      expect(qb.carts.get(other)!.items).toHaveLength(1);
      if (++waits === 2) qb.carts.delete(other);
    });
    expect(waits).toBe(2);
    expect(mine).not.toBe(other);
    expect(qb.carts.get(mine)!.items as Line[]).toHaveLength(1);
  });

  it("gives up when the other cart stays in use, and leaves it as it was", async () => {
    const other = await openOwnCart({ iSku: 1, quantity: 1 });
    await expect(openOwnCart({ iSku: 2, quantity: 1 }, noWait)).rejects.toThrow("in use by another sale");
    expect(qb.carts.get(other)!.items.map((l) => l.iSku)).toEqual([1]);
  });

  it("deletes a cart that a crash left behind", async () => {
    qb.now = "2026-12-01T12:00:00";
    const old = await openOwnCart({ iSku: 1, quantity: 1 });
    const mine = await openOwnCart({ iSku: 2, quantity: 1 }, noWait);
    expect(qb.carts.has(old)).toBe(false);
    expect(qb.carts.get(mine)!.items.map((l) => l.iSku)).toEqual([2]);
  });

  it("refuses a checkout with a foreign or a missing line", async () => {
    const c = await openOwnCart({ iSku: 1, quantity: 1 });
    await expect(assertOwnCart(c, [{ iSku: 1, quantity: 1 }, { iSku: 1, quantity: 1 }])).rejects.toThrow("misses a line");
    qb.carts.get(c)!.items.push({ iCartItem: 9, iSku: 7, quantity: 1 });
    await expect(assertOwnCart(c, [{ iSku: 1, quantity: 1 }])).rejects.toThrow("another sale");
  });

  it("a refused checkout leaves no cart open; one without an answer keeps it", async () => {
    qb.checkoutError = 400;
    await expect(book("a", 1)).rejects.toThrow("checkout");
    expect(qb.carts.size).toBe(0);
    qb.checkoutError = 504;
    await expect(book("b", 1)).rejects.toThrow("checkout");
    expect(qb.carts.size).toBe(1);
  });

  it("a failed sale does not block the next one", async () => {
    await expect(withCartLock(() => Promise.reject(new Error("x")))).rejects.toThrow("x");
    expect(await withCartLock(async () => 5)).toBe(5);
  });
});
