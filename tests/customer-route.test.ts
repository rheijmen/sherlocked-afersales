import { describe, expect, it, vi } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import type { BookOrderInput, Sale, SaleLog } from "@/lib/order/types";
import { toBookings } from "@/lib/quinbook/bookings";
import { customerRoute, quinbookOrderBooker } from "@/lib/quinbook/orders";

// R1 / R2 (2026-12-11): which Quinbook customer a new order goes to. Each route behind its own switch.
const voucher = [{ kind: "voucher" }];
const merch = [{ kind: "merch" }];
const R1 = { QUINBOOK_CUSTOMER_FROM_BOOKING: "1" };
const R2 = { WALKIN_SALES_ENABLED: "1", QUINBOOK_WALKIN_CUSTOMER_ID: "7000001" };

describe("customer route", () => {
  it("everything off: only the test host books (test contact, mail as in all test orders)", () => {
    expect(customerRoute({ hostIsTest: true, lines: merch }, {})).toMatchObject({ route: "test", silent: false });
    expect(customerRoute({ hostIsTest: false, lines: voucher, guestCustomerId: 42 }, {})).toEqual({ refused: "customer_lookup_missing" });
    expect(customerRoute({ hostIsTest: false, lines: merch }, {})).toEqual({ refused: "customer_lookup_missing" });
  });
  it("R1: voucher for a booked guest goes to that booking's customer and Quinbook mails the booker", () => {
    expect(customerRoute({ hostIsTest: false, lines: voucher, guestCustomerId: 42 }, R1)).toEqual({ iCustomer: 42, silent: false, route: "booking" });
    expect(customerRoute({ hostIsTest: false, lines: voucher, guestCustomerId: null }, R1)).toEqual({ refused: "voucher_needs_booked_guest" });
    expect(customerRoute({ hostIsTest: false, lines: merch }, R1)).toEqual({ refused: "customer_lookup_missing" }); // R1 is for vouchers only
  });
  it("R2: merch, Vrij bedrag and giveaways go to the walk-in contact without mail; refused clearly when the id is unset", () => {
    for (const k of ["merch", "free", "giveaway"]) expect(customerRoute({ hostIsTest: false, lines: [{ kind: k }] }, R2)).toEqual({ iCustomer: 7000001, silent: true, route: "walkin" });
    expect(customerRoute({ hostIsTest: false, lines: merch }, { WALKIN_SALES_ENABLED: "1" })).toEqual({ refused: "walkin_not_configured" });
    expect(customerRoute({ hostIsTest: false, lines: voucher, guestCustomerId: 42 }, R2)).toEqual({ refused: "customer_lookup_missing" }); // a voucher never goes to walk-in
  });
  it("voucher + merch in one cart: one order, so it needs the voucher route (R1)", () => {
    expect(customerRoute({ hostIsTest: false, lines: [...voucher, ...merch], guestCustomerId: 42 }, { ...R1, ...R2 })).toMatchObject({ route: "booking" });
  });
});

describe("guest's customer id comes from the booking, server-side only", () => {
  it("toBookings keeps the booker's iCustomer", () => {
    const today = "2026-12-11";
    const [b] = toBookings([{ iOrder: 1, customer: { iCustomer: 2868085, firstName: "A", lastName: "B", emailAddress: "a@b.nl" }, orderItems: [{ type: "ticketpools", iEvent: 14287, quantity: 3, slotStart: `${today} 18:00:00` }] }] as never, today);
    expect(b.customerId).toBe(2868085);
  });
});

describe("sale flow with R1 on", () => {
  it("passes the booking's customer to the booker; the tablet response never carries it", async () => {
    vi.stubEnv("QUINBOOK_CUSTOMER_FROM_BOOKING", "1");
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const v = catalogue.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
    const host = HOSTS.find((h) => !h.test)!;
    const store = new Map<string, Sale>();
    const log: SaleLog = { create: async (s) => void store.set(s.id, structuredClone(s)), update: async (s) => void store.set(s.id, structuredClone(s)), get: async (id) => structuredClone(store.get(id) ?? null), findByClientSaleId: async () => null };
    const booked: BookOrderInput[] = [];
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "successful", transactionCode: "TX", transactionId: "t", amountCents: v.priceCents, tipCents: 0 }), cancel: async () => {} },
      orders: { book: async (i) => (booked.push(i), { orderId: 9, orderNumber: "N" }), issuedVouchers: async () => [], refusal: quinbookOrderBooker.refusal },
      log,
      guests: { emailFor: async () => "guest@example.com", customerFor: async () => 2868085 },
      bookings: async () => null,
      newId: () => "s1",
    });
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: v.itemId, qty: 1, priceCents: v.priceCents }], recipient: { type: "guest", guestRef: "qb-1-2-3" }, readerId: "r" });
    if (!r.ok) throw new Error(JSON.stringify(r));
    await svc.poll(r.sale.id);
    expect(booked[0].recipientCustomerId).toBe(2868085);
    const { publicSale } = await import("@/app/api/sales/view");
    expect(JSON.stringify(publicSale(store.get("s1")!))).not.toMatch(/2868085/);
    vi.unstubAllEnvs();
  });
  it("voucher to another email with R1 on: refused before the Solo (R3 not built)", async () => {
    vi.stubEnv("QUINBOOK_CUSTOMER_FROM_BOOKING", "1");
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const v = catalogue.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
    let started = 0;
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => (started++, { checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [], refusal: quinbookOrderBooker.refusal },
      log: { create: async () => {}, update: async () => {}, get: async () => null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s",
    });
    const r = await svc.start({ hostId: HOSTS.find((h) => !h.test)!.id, location: "beurs", clientSaleId: "c2", lines: [{ itemId: v.itemId, qty: 1, priceCents: v.priceCents }], recipient: { type: "email", email: "someone@example.com" }, readerId: "r" });
    expect(r).toEqual({ ok: false, error: "not_bookable", reason: "voucher_needs_booked_guest" });
    expect(started).toBe(0);
    vi.unstubAllEnvs();
  });
});

describe("R2 on: tip-only and mixed carts (orchestrator check, 2026-12-15)", () => {
  it("a tip-only sale needs no customer at all: never refused", () => {
    vi.stubEnv("WALKIN_SALES_ENABLED", "1");
    vi.stubEnv("QUINBOOK_WALKIN_CUSTOMER_ID", "7000001");
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [] })).toBeNull();
    vi.unstubAllEnvs();
  });
  it("voucher + merch with R1 and R2 on: the voucher route wins, merch goes on the guest's order", () => {
    const both = { ...R1, ...R2 };
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "voucher" }, { kind: "merch" }], guestCustomerId: 42 }, both)).toEqual({ iCustomer: 42, silent: false, route: "booking" });
    // merch alone with both on: walk-in, no mail
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "merch" }] }, both)).toEqual({ iCustomer: 7000001, silent: true, route: "walkin" });
  });
});
