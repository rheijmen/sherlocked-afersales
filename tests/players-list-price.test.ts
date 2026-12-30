import { beforeEach, describe, expect, it, vi } from "vitest";

// Late discount on added players: the guest pays the normal price difference. Quinbook mocked, never called live.
// Prices as Quinbook gave them on 30 Dec 2026 (The Vault, past slot): 199 and 209, with 10% late discount 179.10 and 188.10.
const st = { orderTotal: 199, paid: 199, orderDiscount: 0, lineDiscount: 0, factor: 0.9, pinWorks: true, qty: 4, pinned: null as number | null };
const writes: { method: string; path: string; body?: unknown }[] = [];
const LIST: Record<number, number> = { 4: 199, 5: 209 };
const slotStart = "2026-12-30 19:00:00";

vi.mock("@/lib/quinbook/client", async (orig) => ({
  QuinbookError: (await orig<typeof import("@/lib/quinbook/client")>()).QuinbookError,
  quinbookGet: async (path: string) => {
    if (path.endsWith("/calculate")) {
      const list = LIST[st.qty];
      const price = st.pinned ?? Math.round(list * st.factor * 100) / 100;
      return { total: price, totalDiscount: st.lineDiscount, items: [{ iSku: 213768, quantity: st.qty, totalPrice: list, adjustedPrice: price, discount: st.lineDiscount, couponErrors: null }] };
    }
    if (path.startsWith("/v1/slots/event/")) return { event: { slots: [{ ticketPool: { iTicketPool: 1, name: "Weekdays", iSku: 213768, minOrder: 2, maxOrder: 7 } }] } };
    return { iOrder: 1, total: st.orderTotal, totalPayed: st.paid, totalDiscount: st.orderDiscount, customer: { iCustomer: 2 }, items: [{ iOrderItem: 1, iSku: 213768, iEvent: 12770, quantity: 4, slotStart }] };
  },
  quinbookWrite: async (method: string, path: string, body?: { quantity?: number; manualAdjustment?: number }) => {
    writes.push({ method, path, body });
    if (path.endsWith("/to-cart")) return { iCart: 5, items: [{ iCartItem: 7, iSku: 213768, quantity: 4, slotStart }] };
    if (body?.quantity) st.qty = body.quantity;
    if (body?.manualAdjustment && st.pinWorks) st.pinned = body.manualAdjustment;
    return {};
  },
}));

import { calculateAddPlayers } from "@/lib/quinbook/players";

const add = () => calculateAddPlayers({ iOrder: 1, iOrderItem: 1, add: 1 });
const pins = () => writes.filter((w) => (w.body as { manualAdjustment?: number } | undefined)?.manualAdjustment !== undefined);

beforeEach(() => {
  writes.length = 0;
  Object.assign(st, { orderTotal: 199, paid: 199, orderDiscount: 0, lineDiscount: 0, factor: 0.9, pinWorks: true, qty: 4, pinned: null });
});

describe("added players under a late discount", () => {
  it("booking paid at full price: EUR 10, not free", async () => {
    expect(await add()).toMatchObject({ deltaCents: 1000, newTotalCents: 20900 });
    expect(pins()).toHaveLength(1);
  });
  it("booked with a late discount: also the normal difference", async () => {
    Object.assign(st, { orderTotal: 179.1, paid: 179.1 });
    expect(await add()).toMatchObject({ deltaCents: 1000, newTotalCents: 18910 });
  });
  it("no late discount: Quinbook's own price, no pin", async () => {
    st.factor = 1;
    expect(await add()).toMatchObject({ deltaCents: 1000 });
    expect(pins()).toHaveLength(0);
  });
  it("Quinbook does not confirm the pinned price: stop, cart deleted", async () => {
    st.pinWorks = false;
    await expect(add()).rejects.toMatchObject({ code: "QUINBOOK" });
    expect(writes.at(-1)).toMatchObject({ method: "DELETE", path: "/v2/order/cart/5" });
  });
  it("coupon booking that would become cheaper: to the manager, never free", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    Object.assign(st, { orderDiscount: 5, lineDiscount: 5 });
    await expect(add()).rejects.toMatchObject({ code: "DISCOUNT_LOST" });
    expect(pins()).toHaveLength(0);
    warn.mockRestore();
  });
});
