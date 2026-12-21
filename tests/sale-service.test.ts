import { describe, expect, it } from "vitest";
import { HOSTS, MAX_PAYMENT_ATTEMPTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import type { OrderBooker, Sale, SaleLog } from "@/lib/order/types";
import type { PaymentProvider, PaymentResult } from "@/lib/payment/types";

const catalogue = buildCatalogue(demoStock(), { source: "demo" });
const v150 = catalogue.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
const host = HOSTS.find((h) => !h.test)!;

function setup(results: PaymentResult[], opts: { bookFails?: boolean } = {}) {
  const store = new Map<string, Sale>();
  const log: SaleLog = {
    create: async (s) => void store.set(s.id, structuredClone(s)),
    update: async (s) => void store.set(s.id, structuredClone(s)),
    get: async (id) => structuredClone(store.get(id) ?? null),
    findByClientSaleId: async (c) => [...store.values()].find((s) => s.clientSaleId === c) ?? null,
  };
  const calls = { started: 0, cancelled: 0, booked: [] as unknown[] };
  const payment: PaymentProvider = {
    name: "demo",
    startCheckout: async (req) => ({ checkoutId: `co-${req.attempt}`, ...(calls.started++, {}) }),
    getResult: async () => results.shift() ?? { status: "pending" },
    cancel: async () => void calls.cancelled++,
  };
  const orders: OrderBooker = {
    book: async (input) => {
      if (opts.bookFails) throw new Error("Quinbook 500");
      calls.booked.push(input);
      return { orderId: 42, orderNumber: "TEST-42" };
    },
    issuedVouchers: async () => [{ code: "ABCD1234", creditCents: 15000, validUntil: "2029-12-08" }],
  };
  let n = 0;
  const svc = createSaleService({
    freshCatalogue: async () => catalogue,
    payment,
    orders,
    log,
    guests: { emailFor: async (ref) => (ref === "g1" ? "guest@example.com" : null) },
    bookings: async () => null,
    newId: () => `sale-${++n}`,
  });
  return { svc, calls };
}

const voucherReq = (extra: object = {}) => ({
  hostId: host.id,
  location: "beurs" as const,
  clientSaleId: "c1",
  lines: [{ itemId: v150.itemId, qty: 1, priceCents: 12750 }],
  recipient: { type: "guest" as const, guestRef: "g1" },
  readerId: "rdr-1",
  ...extra,
});
const ok = { status: "successful" as const, transactionCode: "TX1", transactionId: "id1", amountCents: 12750, tipCents: 0 };
const declined = { status: "failed" as const, reason: "declined" as const };

describe("sale service", () => {
  it("logs, charges, books, then reads the voucher code", async () => {
    const { svc, calls } = setup([ok]);
    const r = await svc.start(voucherReq());
    expect(r.ok && r.sale.status).toBe("paying");
    if (!r.ok) return;
    expect(r.sale.recipientEmail).toBe("guest@example.com");
    expect((await svc.poll(r.sale.id))!.status).toBe("booked");
    expect(calls.booked).toHaveLength(1);
    expect((calls.booked[0] as { transactionCode: string }).transactionCode).toBe("TX1");
    const s = await svc.poll(r.sale.id);
    expect(s!.vouchers[0].code).toBe("ABCD1234");
  });

  it("auto-retries a declined payment, up to the maximum, then fails without booking", async () => {
    const { svc, calls } = setup(Array(MAX_PAYMENT_ATTEMPTS).fill(declined));
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error("start failed");
    let s: Sale | null = r.sale;
    for (let i = 0; i < MAX_PAYMENT_ATTEMPTS; i++) s = await svc.poll(r.sale.id);
    expect(s!.status).toBe("failed");
    expect(s!.attempt).toBe(MAX_PAYMENT_ATTEMPTS);
    expect(calls.started).toBe(MAX_PAYMENT_ATTEMPTS);
    expect(calls.booked).toHaveLength(0);
  });

  it("succeeds on the second attempt", async () => {
    const { svc } = setup([declined, ok]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error("start failed");
    expect((await svc.poll(r.sale.id))!.attempt).toBe(2);
    expect((await svc.poll(r.sale.id))!.status).toBe("booked");
  });

  it("flags a paid sale whose Quinbook booking failed, never charging again", async () => {
    const { svc, calls } = setup([ok], { bookFails: true });
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error("start failed");
    const s = await svc.poll(r.sale.id);
    expect(s!.status).toBe("needs_repair");
    expect(s!.payment!.transactionCode).toBe("TX1");
    expect(calls.started).toBe(1);
  });

  it("is idempotent on clientSaleId (double tap)", async () => {
    const { svc, calls } = setup([]);
    const a = await svc.start(voucherReq());
    const b = await svc.start(voucherReq());
    expect(a.ok && b.ok && a.sale.id === b.sale.id).toBe(true);
    expect(calls.started).toBe(1);
  });

  it("requires a recipient for vouchers, not for merch", async () => {
    const { svc } = setup([]);
    expect(await svc.start(voucherReq({ recipient: undefined }))).toEqual({ ok: false, error: "recipient_required" });
    expect(await svc.start(voucherReq({ recipient: { type: "email", email: "nope" } }))).toEqual({ ok: false, error: "invalid_email" });
    expect(await svc.start(voucherReq({ recipient: { type: "guest", guestRef: "zz" } }))).toEqual({ ok: false, error: "unknown_guest" });
    const merch = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c2", readerId: "rdr-1", lines: [{ itemId: tote.itemId, qty: 1, priceCents: 1000 }] });
    expect(merch.ok).toBe(true);
  });

  it("sends every payment to the tablet's own reader, and refuses without one", async () => {
    const { svc } = setup([]);
    expect(await svc.start(voucherReq({ readerId: undefined }))).toEqual({ ok: false, error: "reader_required" });
    const r = await svc.start(voucherReq({ readerId: "rdr-tablet-2" }));
    expect(r.ok && r.sale.readerId).toBe("rdr-tablet-2");
  });

  it("rejects unknown hosts and stale prices before any payment", async () => {
    const { svc, calls } = setup([]);
    expect(await svc.start(voucherReq({ hostId: "nobody" }))).toEqual({ ok: false, error: "unknown_host" });
    const stale = await svc.start(voucherReq({ lines: [{ itemId: v150.itemId, qty: 1, priceCents: 100 }] }));
    expect(stale.ok).toBe(false);
    expect(calls.started).toBe(0);
  });

  it("cancel stops the reader; a payment that slipped through is still booked", async () => {
    const a = setup([{ status: "failed", reason: "cancelled" }]);
    const r = await a.svc.start(voucherReq());
    if (!r.ok) throw new Error();
    expect((await a.svc.cancel(r.sale.id))!.status).toBe("failed");
    expect(a.calls.cancelled).toBe(1);

    const b = setup([ok]);
    const r2 = await b.svc.start(voucherReq());
    if (!r2.ok) throw new Error();
    expect((await b.svc.cancel(r2.sale.id))!.status).toBe("booked");
  });

  it("host cancel followed by FAILED (how SumUp reports a terminate) is not retried", async () => {
    const { svc, calls } = setup([declined]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error();
    const s = await svc.cancel(r.sale.id);
    expect(s!.status).toBe("failed");
    expect(s!.lastError).toBe("cancelled");
    expect(calls.started).toBe(1);
  });

  it("a cancel reported by SumUp (Solo) after one decline: no further retry, ends 'cancelled', not 'declined'", async () => {
    const { svc, calls } = setup([declined, { status: "failed", reason: "cancelled" }]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error();
    expect((await svc.poll(r.sale.id))!.attempt).toBe(2); // the decline was retried once
    const s = await svc.poll(r.sale.id);
    expect([s!.status, s!.lastError, s!.attempt]).toEqual(["failed", "cancelled", 2]);
    expect(calls.started).toBe(2);
  });

  it("host cancel with a still-pending result stays paying and settles on the next poll without retry", async () => {
    const { svc, calls } = setup([{ status: "pending" }, declined]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error();
    expect((await svc.cancel(r.sale.id))!.status).toBe("paying");
    const s = await svc.poll(r.sale.id);
    expect(s!.status).toBe("failed");
    expect(calls.started).toBe(1);
  });

  it("never books when SumUp's verified amount differs from the sale total", async () => {
    const { svc, calls } = setup([{ ...ok, amountCents: 12751 }]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error();
    const s = await svc.poll(r.sale.id);
    expect(s!.status).toBe("needs_repair");
    expect(calls.booked).toHaveLength(0);
  });

  it("a tip on top of the total is fine", async () => {
    const { svc } = setup([{ ...ok, amountCents: 13750, tipCents: 1000 }]);
    const r = await svc.start(voucherReq());
    if (!r.ok) throw new Error();
    expect((await svc.poll(r.sale.id))!.status).toBe("booked");
  });
});

describe("giveaway (Tote bag promo)", () => {
  it("books a giveaway-only sale without the card reader", async () => {
    const { svc, calls } = setup([]);
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "g1", lines: [{ itemId: tote.itemId, qty: 1, priceCents: 0, giveaway: true }] });
    expect(r.ok && r.sale.status).toBe("booked");
    expect(calls.started).toBe(0);
    const booked = calls.booked[0] as { amountCents: number; transactionCode: string | null; lines: { kind: string; priceCents: number }[] };
    expect(booked.amountCents).toBe(0);
    expect(booked.transactionCode).toBeNull();
    expect(booked.lines.map((l) => [l.kind, l.priceCents])).toEqual([["giveaway", 0]]);
  });
  it("charges only the paid lines in a mixed cart", async () => {
    const { svc, calls } = setup([]);
    const r = await svc.start({
      hostId: host.id,
      location: "beurs",
      clientSaleId: "g2",
      readerId: "rdr-1",
      lines: [
        { itemId: tote.itemId, qty: 1, priceCents: 1000 },
        { itemId: tote.itemId, qty: 2, priceCents: 0, giveaway: true },
      ],
    });
    expect(r.ok && r.sale.totalCents).toBe(1000);
    expect(r.ok && r.sale.status).toBe("paying");
    expect(calls.started).toBe(1);
  });

  it("above the SumUp cap: refused before anything is logged, charged or booked (test limit EUR 1)", async () => {
    const store: Sale[] = [];
    const log: SaleLog = { create: async (x) => void store.push(x), update: async () => {}, get: async () => null, findByClientSaleId: async () => null };
    let started = 0;
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => (started++, { checkoutId: "co" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => { throw new Error("must not book"); }, issuedVouchers: async () => [] },
      log,
      guests: { emailFor: async () => "guest@example.com" },
      bookings: async () => null,
      newId: () => "s",
      maxAmountCents: 100,
    });
    const r = await svc.start(voucherReq());
    expect(r).toEqual({ ok: false, error: "above_cap", capCents: 100 });
    expect(store).toHaveLength(0);
    expect(started).toBe(0);
  });
});
