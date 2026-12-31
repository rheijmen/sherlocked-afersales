import { afterEach, describe, expect, it, vi } from "vitest";

// R3 (Rik approved 2026-12-15): a voucher to "Ander e-mailadres". Quinbook mocked: never called live.
const calls: { method: string; path: string; body?: unknown }[] = [];
let searchRows: unknown[] = [];
let cartLines: unknown[] = [];
vi.mock("@/lib/quinbook/client", () => ({
  quinbookGet: async (path: string) => {
    calls.push({ method: "GET", path });
    if (path.startsWith("/v2/order?search=")) return { items: searchRows };
    if (path === "/v2/order/cart/9") return { iCart: 9, items: cartLines };
    return { iOrder: 555, orderNumber: "TEST-555" };
  },
  quinbookWrite: async (method: string, path: string, body: unknown) => {
    calls.push({ method, path, body });
    if (path === "/v2/order/cart/items") return { iCart: 9, items: (cartLines = [...(((body as { iCart?: number }).iCart && cartLines) || []), body]) };
    if (path.endsWith("/checkout")) return { iOrder: 555, iCustomer: 7000001 };
    return {};
  },
}));

import { customerRoute, pickCustomerByEmail, quinbookOrderBooker, splitName } from "@/lib/quinbook/orders";
import type { QuotedLine } from "@/lib/order/quote";

afterEach(() => {
  vi.unstubAllEnvs();
  calls.length = 0;
  searchRows = [];
});
const voucherLine = { key: "item:1", itemId: 1, sku: 900001, qty: 1, priceCents: 8500, creditCents: 10000, kind: "voucher", category: "vouchers", name: "Voucher", size: null, taxRate: 9 } as unknown as QuotedLine;
const merchLine = { ...voucherLine, key: "item:2", itemId: 2, sku: 111, kind: "merch", creditCents: null, priceCents: 1250 } as unknown as QuotedLine;
const R3 = { VOUCHER_TO_EMAIL_ENABLED: "1" };

describe("customerRoute R3", () => {
  const typed = { hostIsTest: false, lines: [{ kind: "voucher" }], recipientEmail: "anna@example.com", recipientName: "Anna de Vries" };
  it("off: today's refusal stays", () => {
    expect(customerRoute(typed, {})).toEqual({ refused: "voucher_needs_booked_guest" });
  });
  it("on: the email route, mailed (silent false)", () => {
    expect(customerRoute(typed, R3)).toEqual({ route: "email", silent: false, email: "anna@example.com", name: "Anna de Vries" });
    expect(customerRoute({ ...typed, lines: [{ kind: "voucher" }, { kind: "merch" }] }, R3)).toMatchObject({ route: "email" });
  });
  it("a guest picked from the list still uses R1; without a name R3 does not apply", () => {
    expect(customerRoute({ ...typed, guestCustomerId: 42 }, { ...R3, QUINBOOK_CUSTOMER_FROM_BOOKING: "1" })).toEqual({ iCustomer: 42, silent: false, route: "booking" });
    expect(customerRoute({ ...typed, recipientName: null }, R3)).toEqual({ refused: "customer_lookup_missing" });
  });
});

describe("finding the customer by email", () => {
  it("exact, case-insensitive; the newest order wins when several customers match", () => {
    const rows = [
      { iOrder: 10, customer: { iCustomer: 1, emailAddress: "Anna@Example.com" } },
      { iOrder: 30, customer: { iCustomer: 2, emailAddress: "anna@example.com" } },
      { iOrder: 40, customer: { iCustomer: 3, emailAddress: "anna@example.com.au" } },
    ];
    expect(pickCustomerByEmail(rows, " ANNA@example.com ")).toEqual({ iCustomer: 2, candidates: 2 });
    expect(pickCustomerByEmail(rows, "bob@example.com")).toBeNull();
  });
  it("names", () => {
    expect(splitName("  Anna   de Vries ")).toEqual({ firstName: "Anna", lastName: "de Vries" });
    expect(splitName("Anna")).toEqual({ firstName: "Anna", lastName: "-" });
  });
});

describe("book() with R3 (Quinbook mocked)", () => {
  const input = { saleId: "s1", hostId: "h-anouk-bakker", location: "beurs" as const, lines: [voucherLine, merchLine], recipientEmail: "anna@example.com", recipientName: "Anna de Vries", recipientCustomerId: null, amountCents: 9750, transactionCode: "TX1" };
  it("known email: checkout on that iCustomer, mailed", async () => {
    vi.stubEnv("VOUCHER_TO_EMAIL_ENABLED", "1");
    searchRows = [{ iOrder: 77, customer: { iCustomer: 7000001, emailAddress: "anna@example.com" } }];
    await quinbookOrderBooker.book(input);
    const search = calls.find((c) => c.path.startsWith("/v2/order?search="))!;
    expect(search.path).toContain("search=anna%40example.com");
    expect(search.path).toContain("dateFrom=2020-01-01");
    const checkout = calls.find((c) => c.path.endsWith("/checkout"))!.body as { customer: unknown; silent: boolean };
    expect(checkout.customer).toEqual({ iCustomer: 7000001 });
    expect(checkout.silent).toBe(false);
    expect(calls.find((c) => c.path === "/v2/order/555/payments")!.body).toMatchObject({ amount: 97.5, reference: "TX1" });
  });
  it("new email: the checkout creates the customer from the typed name", async () => {
    vi.stubEnv("VOUCHER_TO_EMAIL_ENABLED", "1");
    await quinbookOrderBooker.book(input);
    const checkout = calls.find((c) => c.path.endsWith("/checkout"))!.body as { customer: unknown };
    expect(checkout.customer).toEqual({ firstName: "Anna", lastName: "de Vries", emailAddress: "anna@example.com", language: "en" });
  });
  it("off: refused before the Solo, and book() throws as the last guard", async () => {
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [voucherLine], recipientEmail: "anna@example.com" })).toBe("voucher_needs_booked_guest");
    await expect(quinbookOrderBooker.book(input)).rejects.toThrow();
    expect(calls.filter((c) => c.method !== "GET")).toEqual([]);
  });
  it("on: not refused", () => {
    vi.stubEnv("VOUCHER_TO_EMAIL_ENABLED", "1");
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [voucherLine], recipientEmail: "anna@example.com" })).toBeNull();
  });
});

describe("sale service: the typed name", () => {
  it("a name of one character is refused; the email + name reach the booker's refusal", async () => {
    const { createSaleService } = await import("@/lib/order/service");
    const { buildCatalogue } = await import("@/lib/catalogue/build");
    const { demoStock } = await import("@/lib/catalogue/demo");
    const { HOSTS } = await import("@/config/app");
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const v = catalogue.products.find((p) => p.category === "vouchers")!.variants[0];
    const seen: unknown[] = [];
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [], refusal: (i) => (seen.push(i.recipientEmail), "voucher_needs_booked_guest") },
      log: { create: async () => {}, update: async () => {}, get: async () => null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s",
    });
    const req = (name: string) => ({ hostId: HOSTS.find((h) => !h.test)!.id, location: "beurs" as const, clientSaleId: "c", lines: [{ itemId: v.itemId, qty: 1, priceCents: v.priceCents }], recipient: { type: "email" as const, email: "anna@example.com", name }, readerId: "r" });
    expect(await svc.start(req("A"))).toEqual({ ok: false, error: "invalid_name" });
    expect(await svc.start(req("Anna de Vries"))).toMatchObject({ ok: false, error: "not_bookable", reason: "voucher_needs_booked_guest" });
    expect(seen).toEqual(["anna@example.com"]);
  });
});
