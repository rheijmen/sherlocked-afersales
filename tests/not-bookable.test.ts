import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import type { QuotedLine } from "@/lib/order/quote";
import type { Sale, SaleLog } from "@/lib/order/types";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";

// Production has ordering on (2026-12-11). Booking for a real host fails after payment (customer lookup
// not built; players booking not built), so those sales are refused before the Solo.
const line = (kind: QuotedLine["kind"]): QuotedLine => ({ key: kind, itemId: 1, sku: 1, qty: 1, priceCents: 100, creditCents: null, kind, category: "shop", name: "x", size: null, taxRate: 21 });

describe("quinbook booker: known gaps", () => {
  it("non-test host + any line that creates a new order: customer lookup missing", () => {
    for (const k of ["voucher", "merch", "free", "giveaway"] as const) expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [line(k)] })).toBe("customer_lookup_missing");
  });
  it("test host: bookable (test contact); players: never bookable yet", () => {
    expect(quinbookOrderBooker.refusal!({ hostIsTest: true, lines: [line("merch"), line("free")] })).toBeNull();
    expect(quinbookOrderBooker.refusal!({ hostIsTest: true, lines: [line("players")] })).toBe("players_not_bookable");
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [line("players")] })).toBe("players_not_bookable");
  });
});

describe("sale service: refused before anything is logged or charged", () => {
  it("real host buying a tote bag: not_bookable, no OS row, nothing on the Solo", async () => {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
    const host = HOSTS.find((h) => !h.test)!;
    const store: Sale[] = [];
    let started = 0;
    const log: SaleLog = { create: async (s) => void store.push(s), update: async () => {}, get: async () => null, findByClientSaleId: async () => null };
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => (started++, { checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => { throw new Error("must not book"); }, issuedVouchers: async () => [], refusal: quinbookOrderBooker.refusal },
      log,
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s",
    });
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "r" });
    expect(r).toEqual({ ok: false, error: "not_bookable", reason: "customer_lookup_missing" });
    expect(store).toHaveLength(0);
    expect(started).toBe(0);
  });
  it("Pickup payment alone needs no customer (payment on an existing order); mixed with a new-order line it is refused for a real host", () => {
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [line("pickup")] })).toBeNull();
    expect(quinbookOrderBooker.refusal!({ hostIsTest: false, lines: [line("pickup"), line("merch")] })).toBe("customer_lookup_missing");
  });
});
