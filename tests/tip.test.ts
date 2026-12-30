import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createOsWriter, type SqlClient } from "@/lib/order/os-log";
import { quoteCart } from "@/lib/order/quote";
import { createSaleService } from "@/lib/order/service";
import { orderCentsOf, quoteWithTip, splitTip, TIP_MAX_CENTS } from "@/lib/order/tip";
import type { BookOrderInput, Sale } from "@/lib/order/types";
import type { PaymentResult } from "@/lib/payment/types";

// Tips (Rik, 2026-12-15): SumUp charges order + tip; Quinbook gets the order only; OS gets tip_cents.

const catalogue = buildCatalogue(demoStock(), { source: "demo" });
const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
const host = HOSTS.find((h) => !h.test)!;
const testHost = HOSTS.find((h) => h.test)!;
const q = (lines: Parameters<typeof quoteWithTip>[0], enabled = true, h = host) => quoteWithTip(lines, (rest) => quoteCart(catalogue, rest, h), { enabled, host: h });
const item = { itemId: tote.itemId, qty: 1, priceCents: tote.priceCents };

describe("the split", () => {
  it("order + tip = what SumUp charges; the order alone goes to Quinbook", () => {
    const r = q([item, { type: "tip", amountCents: 250 }]);
    expect(r.ok).toBe(true);
    expect(r.totalCents).toBe(tote.priceCents + 250);
    expect(r.tipCents).toBe(250);
    expect(r.lines.map((l) => l.kind)).toEqual(["merch"]);
    expect(orderCentsOf({ totalCents: r.totalCents, tipCents: r.tipCents })).toBe(tote.priceCents);
  });
  it("tip only: valid from EUR 1.00, no order lines", () => {
    const r = q([{ type: "tip", amountCents: 500 }]);
    expect(r).toMatchObject({ ok: true, totalCents: 500, tipCents: 500, lines: [], noPayment: false, errors: [] });
    expect(q([{ type: "tip", amountCents: 99 }]).errors).toEqual(["below_card_minimum"]);
  });
  it("a tip lifts a small order over the card minimum, and a giveaway cart into a paid one", () => {
    const give = catalogue.products.find((p) => p.giveaway)?.variants[0];
    if (give) {
      const r = q([{ itemId: give.itemId, qty: 1, priceCents: 0, giveaway: true }, { type: "tip", amountCents: 200 }]);
      expect(r).toMatchObject({ ok: true, noPayment: false, totalCents: 200, tipCents: 200 });
    }
  });
  it("refused: tips off, the test account, more than one tip, odd amounts", () => {
    expect(q([item, { type: "tip", amountCents: 200 }], false).problems).toEqual([{ key: "tip", reason: "not_allowed" }]);
    expect(q([{ type: "tip", amountCents: 200 }], true, testHost).problems).toEqual([{ key: "tip", reason: "not_allowed" }]);
    expect(q([{ type: "tip", amountCents: 200 }, { type: "tip", amountCents: 300 }]).problems[0].reason).toBe("tip_invalid");
    for (const a of [0, -100, 12.5, TIP_MAX_CENTS + 1, Number.NaN]) expect(q([item, { type: "tip", amountCents: a }]).problems[0].reason).toBe("tip_invalid");
  });
  it("a refused tip is not charged", () => {
    const r = q([item, { type: "tip", amountCents: 200 }], false);
    expect(r.totalCents).toBe(tote.priceCents);
    expect(r.tipCents).toBe(0);
  });
  it("splitTip keeps the order lines in order", () => {
    expect(splitTip([item, { type: "tip", amountCents: 1 }, { ...item, qty: 2 }])).toEqual({ rest: [item, { ...item, qty: 2 }], tips: [{ type: "tip", amountCents: 1 }] });
  });
});

describe("sale service with a tip", () => {
  function setup(result: () => PaymentResult, tipsEnabled = true) {
    const store = new Map<string, Sale>();
    const checkouts: number[] = [];
    const booked: BookOrderInput[] = [];
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async (r) => (checkouts.push(r.amountCents), { checkoutId: "co-1" }), getResult: async () => result(), cancel: async () => {} },
      orders: { book: async (i) => (booked.push(i), { orderId: 9, orderNumber: "TEST-9" }), issuedVouchers: async () => [] },
      log: { create: async (s) => void store.set(s.id, structuredClone(s)), update: async (s) => void store.set(s.id, structuredClone(s)), get: async (id) => structuredClone(store.get(id) ?? null), findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s1",
      tipsEnabled,
      maxAmountCents: 100_000,
    });
    return { svc, store, checkouts, booked };
  }
  const paid = (cents: number): PaymentResult => ({ status: "successful", transactionCode: "TX", transactionId: "id", amountCents: cents, tipCents: 0 });

  it("one checkout for order + tip; Quinbook gets the order amount; the tip stays on the sale", async () => {
    const total = tote.priceCents + 300;
    const t = setup(() => paid(total));
    const r = await t.svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [item, { type: "tip", amountCents: 300 }], readerId: "r" });
    expect(r.ok).toBe(true);
    expect(t.checkouts).toEqual([total]);
    expect((await t.svc.poll("s1"))!.status).toBe("booked");
    expect(t.booked[0].amountCents).toBe(tote.priceCents);
    expect(t.booked[0].lines.map((l) => l.kind)).toEqual(["merch"]);
    expect(t.store.get("s1")).toMatchObject({ totalCents: total, tipCents: 300 });
  });

  it("tip only: SumUp checkout, no Quinbook order, booked", async () => {
    const t = setup(() => paid(500));
    await t.svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ type: "tip", amountCents: 500 }], readerId: "r" });
    expect(t.checkouts).toEqual([500]);
    const s = await t.svc.poll("s1");
    expect(s).toMatchObject({ status: "booked", order: null, tipCents: 500 });
    expect(t.booked).toEqual([]);
  });

  it("the amount check covers the tip: paid without the tip is a repair case, never booked", async () => {
    const t = setup(() => paid(tote.priceCents));
    const err = console.error;
    console.error = () => {};
    await t.svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [item, { type: "tip", amountCents: 300 }], readerId: "r" });
    const s = await t.svc.poll("s1");
    console.error = err;
    expect(s!.status).toBe("needs_repair");
    expect(t.booked).toEqual([]);
  });

  it("tips off: the sale is refused at the quote, nothing is charged", async () => {
    const t = setup(() => paid(0), false);
    const r = await t.svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [item, { type: "tip", amountCents: 300 }], readerId: "r" });
    expect(r).toMatchObject({ ok: false, error: "quote_failed" });
    expect(t.checkouts).toEqual([]);
  });

  it("the cap applies to order + tip", async () => {
    const t = setup(() => paid(0));
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "x" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [] },
      log: { create: async () => {}, update: async () => {}, get: async () => null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s",
      tipsEnabled: true,
      maxAmountCents: tote.priceCents + 100,
    });
    expect(await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c", lines: [item, { type: "tip", amountCents: 101 }], readerId: "r" })).toMatchObject({ ok: false, error: "above_cap" });
    expect(t).toBeTruthy();
  });
});

describe("OS: tip_cents on the paid update", () => {
  const sale = { id: "s1", status: "paid", payment: { transactionCode: "TX", transactionId: "i", tipCents: 0 }, paidAt: "2026-12-15T12:00:00Z", tipCents: 300, lines: [], order: null } as unknown as Sale;
  const recorder = () => {
    const calls: { text: string; params: unknown[] }[] = [];
    const sql: SqlClient = { query: async (text, params) => (calls.push({ text: text.replace(/\s+/g, " "), params }), []) };
    return { sql, calls };
  };
  it("with tips on, the paid update writes tip_cents", async () => {
    const r = recorder();
    await createOsWriter(r.sql, { tips: true }).sync(sale);
    expect(r.calls[0].text).toContain("tip_cents = $4");
    expect(r.calls[0].params[3]).toBe(300);
  });
  it("with tips off, the column is never named (it may not exist yet)", async () => {
    const r = recorder();
    await createOsWriter(r.sql).sync(sale);
    expect(r.calls.every((c) => !c.text.includes("tip_cents"))).toBe(true);
  });
  it("a tip-only sale is booked in OS without a Quinbook order", async () => {
    const r = recorder();
    await createOsWriter(r.sql, { tips: true }).sync({ ...sale, status: "booked" } as Sale);
    const booked = r.calls.find((c) => c.text.includes("status = 'booked'"))!;
    expect(booked.params).toEqual(["s1", null]);
  });
});

describe("parseEuroCents (tip field)", () => {
  it("Dutch and English decimals, euro sign and spaces", async () => {
    const { parseEuroCents } = await import("@/lib/order/tip");
    expect(parseEuroCents("5")).toBe(500);
    expect(parseEuroCents("2,50")).toBe(250);
    expect(parseEuroCents("2.5")).toBe(250);
    expect(parseEuroCents("€ 12,05")).toBe(1205);
    for (const bad of ["", "abc", "1,234", "-5", "1.2.3", "5,"]) expect(parseEuroCents(bad)).toBeNull();
  });
});
