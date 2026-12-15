import { describe, expect, it } from "vitest";
import { parseLocation } from "@/config/app";
import { publicError } from "@/app/api/sales/view";
import { parseCapCents } from "@/lib/payment/cap";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";

// Security review 2026-12-15, the small fixes.

describe("SUMUP_MAX_AMOUNT_CENTS strict parse", () => {
  it("unset or empty: EUR 1.00", () => {
    expect(parseCapCents(undefined)).toBe(100);
    expect(parseCapCents("  ")).toBe(100);
  });
  it("whole cents are taken as they are", () => {
    expect(parseCapCents("100")).toBe(100);
    expect(parseCapCents(" 25000\n")).toBe(25000);
    expect(parseCapCents("0")).toBe(0);
  });
  it("anything else is invalid (null: refuse to charge), never NaN or no cap", () => {
    for (const v of ["1O0", "abc", "1.5", "-100", "1e5", "100 cents", "Infinity", "1234567890"]) expect(parseCapCents(v)).toBeNull();
  });
});

describe("location allowlist", () => {
  it("only beurs and alchemist", () => {
    expect(parseLocation("beurs")).toBe("beurs");
    expect(parseLocation("alchemist")).toBe("alchemist");
    for (const v of ["Beurs", "elsewhere", "", null, undefined, 1, { a: 1 }]) expect(parseLocation(v)).toBeNull();
  });
});

describe("public sale error: a short code only", () => {
  it("keeps codes, drops error text", () => {
    expect(publicError(null)).toBeNull();
    expect(publicError("declined")).toBe("declined");
    expect(publicError("amount_mismatch: paid 200 (tip 0), expected 100")).toBe("amount_mismatch");
    expect(publicError("retry_not_started: SumUp 500 Internal")).toBe("retry_not_started");
    expect(publicError("Quinbook 500: customer guest@example.com not found")).toBe("error");
  });
});

describe("sale service with an invalid cap", () => {
  it("refuses every card payment before anything is logged", async () => {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
    let created = 0;
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [] },
      log: { create: async () => void created++, update: async () => {}, get: async () => null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s",
      maxAmountCents: parseCapCents("1O0"),
    });
    const err = console.error;
    console.error = () => {};
    const r = await svc.start({ hostId: HOSTS.find((h) => !h.test)!.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "r" });
    console.error = err;
    expect(r).toEqual({ ok: false, error: "payment_misconfigured" });
    expect(created).toBe(0);
  });
});

describe("publicSale carries SumUp's answer", () => {
  it("provider is passed through, null when unknown", async () => {
    const { publicSale } = await import("@/app/api/sales/view");
    const base = { id: "s", status: "paying", attempt: 1, totalCents: 100, recipientEmail: null, vouchers: [], order: null, lastError: null } as never;
    expect(publicSale(base).provider).toBeNull();
    expect(publicSale({ ...(base as object), providerStatus: "successful" } as never).provider).toBe("successful");
  });
});
