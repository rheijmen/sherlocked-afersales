import { describe, expect, it, vi } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { quoteCart, type PickupPayInfo } from "@/lib/order/quote";
import { createSaleService } from "@/lib/order/service";
import { toOsRows } from "@/lib/order/os-log";
import type { BookOrderInput, Sale, SaleLog } from "@/lib/order/types";
import type { PaymentResult } from "@/lib/payment/types";
import { QuinbookError } from "@/lib/quinbook/client";
import { recordPickupPayment, successorFrom } from "@/lib/quinbook/orders";
import { APP_SALE_ORDERS_SQL } from "@/lib/pickup-server";
import { sanitizeLines } from "@/lib/order/lines";

// Pickup step 2 (Rik, 2026-12-11): pay the open amount of an online order on the Solo, then record it in Quinbook.
const catalogue = buildCatalogue(demoStock(), { source: "demo" });
const host = HOSTS.find((h) => !h.test)!;
const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
const info = (o: Partial<PickupPayInfo> = {}): Record<number, PickupPayInfo> => ({ 900003: { iOrder: 900003, openCents: 2500, ...o } });
const pickupLine = (priceCents = 2500) => ({ type: "pickup" as const, iOrder: 900003, priceCents });

describe("pickup payment: server check before paying", () => {
  it("charges exactly the fresh open amount, as a 'pickup' line without guest data and without VAT of its own", () => {
    const q = quoteCart(catalogue, [pickupLine()], host, {}, {}, info());
    expect(q.ok).toBe(true);
    expect(q.totalCents).toBe(2500);
    expect(q.lines[0]).toMatchObject({ kind: "pickup", category: "pickup", priceCents: 2500, pickupOrder: 900003, taxRate: null, qty: 1 });
    expect(q.lines[0].name).toBe("Pickup payment");
  });
  it("refuses when the amount changed, the order is paid, gone or replaced, or below the card minimum", () => {
    expect(quoteCart(catalogue, [pickupLine(2000)], host, {}, {}, info()).problems).toEqual([{ key: "pickup:900003", reason: "price_changed", priceCents: 2500 }]);
    expect(quoteCart(catalogue, [pickupLine()], host, {}, {}, info({ openCents: 0 })).problems[0].reason).toBe("pickup_paid");
    expect(quoteCart(catalogue, [pickupLine()], host, {}, {}, {}).problems[0].reason).toBe("pickup_not_found");
    expect(quoteCart(catalogue, [pickupLine()], host, {}, {}, info({ changed: true })).problems[0].reason).toBe("pickup_not_found");
    expect(quoteCart(catalogue, [pickupLine(50)], host, {}, {}, info({ openCents: 50 })).problems[0]).toMatchObject({ reason: "pickup_below_card_minimum", priceCents: 50 });
  });
  it("shares the normal cart with other lines, as an extra player does (Rik 2026-12-11)", () => {
    const q = quoteCart(catalogue, [pickupLine(), { itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], host, {}, {}, info());
    expect(q.ok).toBe(true);
    expect(q.totalCents).toBe(2500 + tote.priceCents);
    expect(q.lines.map((l) => l.kind)).toEqual(["pickup", "merch"]);
  });
  it("is refused while PICKUP_PAY_ENABLED is off (OS release with pickup rows not live yet)", () => {
    expect(quoteCart(catalogue, [pickupLine()], host, {}, {}, info(), false).problems).toEqual([{ key: "pickup:900003", reason: "pickup_pay_off" }]);
  });
});

describe("pickup payment: request parsing (pre-payment check and /api/sales)", () => {
  it("keeps the pickup line from the tablet's request (bug found in the demo: it became item:NaN)", () => {
    expect(sanitizeLines([{ type: "pickup", iOrder: "900003", priceCents: 2500 }])).toEqual([{ type: "pickup", iOrder: 900003, priceCents: 2500 }]);
  });
});

describe("pickup payment: sale flow", () => {
  function setup(result: PaymentResult, pickupOrders = info()) {
    const store = new Map<string, Sale>();
    const log: SaleLog = {
      create: async (s) => void store.set(s.id, structuredClone(s)),
      update: async (s) => void store.set(s.id, structuredClone(s)),
      get: async (id) => structuredClone(store.get(id) ?? null),
      findByClientSaleId: async (c) => [...store.values()].find((s) => s.clientSaleId === c) ?? null,
    };
    const booked: BookOrderInput[] = [];
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co" }), getResult: async () => result, cancel: async () => {} },
      orders: { book: async (i) => (booked.push(i), { orderId: i.lines[0].pickupOrder!, orderNumber: "N1" }), issuedVouchers: async () => [] },
      log,
      guests: { emailFor: async () => null },
      bookings: async () => null,
      pickupOrders: async (ids) => Object.fromEntries(ids.map((id) => [id, pickupOrders[id] ?? null])),
      newId: () => "sale-1",
    });
    return { svc, booked };
  }
  const req = { hostId: host.id, location: "beurs" as const, clientSaleId: "c1", lines: [pickupLine()], readerId: "rdr-1" };

  it("Solo success -> payment recorded on that order with the SumUp code; logged without commission category", async () => {
    const { svc, booked } = setup({ status: "successful", transactionCode: "TXP", transactionId: "id", amountCents: 2500, tipCents: 0 });
    const r = await svc.start(req);
    if (!r.ok) throw new Error(JSON.stringify(r));
    const s = (await svc.poll(r.sale.id))!;
    expect(s.status).toBe("booked");
    expect(booked[0]).toMatchObject({ amountCents: 2500, transactionCode: "TXP", lines: [{ kind: "pickup", pickupOrder: 900003 }] });
    const rows = toOsRows(s);
    expect(rows.lines).toEqual([expect.objectContaining({ product_id: "pickup-payment:900003", category_id: "pickup", quantity: 1, unit_price_paid_cents: 2500, vat_rate_bps: null })]);
    expect(JSON.stringify(rows)).not.toMatch(/Emma|Laurent/);
  });
  it("amount changed since the card was shown: refused before the Solo is touched", async () => {
    const { svc, booked } = setup({ status: "pending" }, info({ openCents: 1500 }));
    const r = await svc.start(req);
    expect(r.ok).toBe(false);
    expect(booked).toHaveLength(0);
  });
});

describe("pickup payment: Quinbook write", () => {
  it("posts the SumUp payment on the order (amount in euros, handler sumup, idempotency key per sale)", async () => {
    const write = vi.fn(async () => ({}));
    expect(await recordPickupPayment({ saleId: "s1", iOrder: 900003, amountCents: 2500, transactionCode: "TXP" }, write as never)).toBe(900003);
    expect(write).toHaveBeenCalledWith("POST", "/v2/order/900003/payments", { amount: 25, paymentHandler: "sumup", reference: "TXP" }, "pickup-payment-s1");
  });
  it("order replaced meanwhile (409 V2_ORDER_CHANGED): the money is taken, so it goes to the successor once", async () => {
    const changed = new QuinbookError("409", 409, "r", { code: "V2_ORDER_CHANGED", details: { successorOrder: 900099 } });
    const write = vi.fn().mockRejectedValueOnce(changed).mockResolvedValueOnce({});
    expect(await recordPickupPayment({ saleId: "s1", iOrder: 900003, amountCents: 2500, transactionCode: "TXP" }, write as never)).toBe(900099);
    expect(write).toHaveBeenLastCalledWith("POST", "/v2/order/900099/payments", { amount: 25, paymentHandler: "sumup", reference: "TXP" }, "pickup-payment-s1-900099");
  });
  it("any other error is not guessed around (the sale becomes a repair case)", async () => {
    const write = vi.fn().mockRejectedValue(new QuinbookError("500", 500, "r", {}));
    await expect(recordPickupPayment({ saleId: "s1", iOrder: 900003, amountCents: 2500, transactionCode: "TXP" }, write as never)).rejects.toThrow();
    expect(successorFrom(new QuinbookError("409", 409, "r", { code: "OTHER" }))).toBeNull();
  });
  it("a pickup payment logged with the order id does not hide that order from Pickup", () => {
    // Only the order the payment is FOR is kept visible; the new order of a mixed cart stays a host-app order.
    expect(APP_SALE_ORDERS_SQL).toMatch(/not exists[\s\S]*product_id = 'pickup-payment:' \|\| s\.quinbook_order_id/);
  });
});
