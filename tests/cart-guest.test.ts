import { afterEach, describe, expect, it, vi } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import type { Sale } from "@/lib/order/types";
import { customerRoute, quinbookOrderBooker } from "@/lib/quinbook/orders";

// CART_GUEST_REQUIRED (Rik, 2026-12-16): every product sale tied to a guest; the invoice goes to that guest.

afterEach(() => vi.unstubAllEnvs());
const ALL = { CART_GUEST_REQUIRED: "1", PLAYERS_ENABLED: "1", QUINBOOK_CUSTOMER_FROM_BOOKING: "1", VOUCHER_TO_EMAIL_ENABLED: "1", WALKIN_SALES_ENABLED: "1", QUINBOOK_WALKIN_CUSTOMER_ID: "7000001" };

describe("customer route with CART_GUEST_REQUIRED", () => {
  it("merch goes to the chosen guest (R1 booking / R3 email), mailed; walk-in is never reached", () => {
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "merch" }], guestCustomerId: 42 }, ALL)).toEqual({ iCustomer: 42, silent: false, route: "booking" });
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "free" }], recipientEmail: "a@b.nl", recipientName: "Anna" }, ALL)).toEqual({ route: "email", silent: false, email: "a@b.nl", name: "Anna" });
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "merch" }] }, ALL)).not.toMatchObject({ route: "walkin" });
  });
  it("off: today's routes are unchanged (merch -> walk-in)", () => {
    expect(customerRoute({ hostIsTest: false, lines: [{ kind: "merch" }], guestCustomerId: 42 }, { ...ALL, CART_GUEST_REQUIRED: "" })).toMatchObject({ route: "walkin" });
  });
});

function setup(env: Record<string, string>, opts: { invoices?: boolean } = {}) {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  const catalogue = buildCatalogue(demoStock(), { source: "demo" });
  const merch = catalogue.products.find((p) => p.kind === "merch" && p.variants.some((v) => (v.stock ?? 1) > 0))!;
  const v = merch.variants.find((x) => (x.stock ?? 1) > 0)!;
  const host = HOSTS.find((h) => !h.test)!;
  const store = new Map<string, Sale>();
  const vault4 = { ref: "qb-77-1", room: "The Vault", start: "", when: "done" as const, shortName: "S V.", maskedEmail: "b***@x.nl", players: 4, weekend: false };
  const svc = createSaleService({
    freshCatalogue: async () => catalogue,
    payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
    orders: { book: async () => ({ orderId: 1, orderNumber: "N" }), issuedVouchers: async () => [], refusal: quinbookOrderBooker.refusal },
    log: { create: async (s) => void store.set(s.id, structuredClone(s)), update: async (s) => void store.set(s.id, structuredClone(s)), get: async (id) => store.get(id) ?? null, findByClientSaleId: async () => null },
    guests: { emailFor: async (ref) => (ref === "qb-77-1" ? "booker@example.com" : ref === "g1" ? "guest@example.com" : null), customerFor: async () => 42 },
    bookings: async (ref) => (ref === "qb-77-1" ? vault4 : null),
    newId: () => "s1",
    invoiceEnabled: () => opts.invoices ?? true,
    invoices: { patchRecipient: async () => ({ ok: true }), resend: async () => ({ kind: "sent" }) },
    cartGuestRequired: () => env.CART_GUEST_REQUIRED === "1",
  });
  const merchLine = { itemId: v.itemId, qty: 1, priceCents: v.priceCents };
  const start = (extra: Record<string, unknown>, lines: unknown[] = [merchLine]) => svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: lines as never, readerId: "r", ...extra });
  return { svc, store, start, merchLine };
}

describe("sale start with CART_GUEST_REQUIRED", () => {
  it("merch without a guest is refused before anything is logged", async () => {
    const t = setup(ALL);
    expect(await t.start({})).toEqual({ ok: false, error: "recipient_required" });
    expect(t.store.size).toBe(0);
  });
  it("'Afrekenen': the invoice goes to the guest's own email, no company fields", async () => {
    const t = setup(ALL);
    const r = await t.start({ recipient: { type: "guest", guestRef: "g1" } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.recipientCustomerId).toBe(42);
    expect(r.sale.invoice).toMatchObject({ status: "pending", email: "guest@example.com", recipient: null });
  });
  it("'Afrekenen + factuurgegevens': company fields, email still the guest's (a typed email is ignored)", async () => {
    const t = setup(ALL);
    const r = await t.start({ recipient: { type: "email", email: "anna@example.com", name: "Anna de Vries" }, invoice: { email: "other@evil.com", companyName: "Acme BV", vatId: "NL857334414B02" } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.invoice).toMatchObject({ email: "anna@example.com", recipient: { companyName: "Acme BV", ustId: "NL857334414B02" } });
  });
  it("Players: no guest needed; invoice only with company fields, to the booker's email", async () => {
    const t = setup(ALL);
    const players = { type: "players", bookingRef: "qb-77-1", add: 2, priceCents: 2000 };
    let r = await t.start({}, [players]);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.invoice ?? null).toBeNull();
    t.store.clear();
    r = await t.start({ invoice: { companyName: "Acme BV" } }, [players]);
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.invoice).toMatchObject({ email: "booker@example.com", recipient: { companyName: "Acme BV" } });
  });
  it("invoices off: the guest is still required, no invoice step", async () => {
    const t = setup(ALL, { invoices: false });
    const r = await t.start({ recipient: { type: "guest", guestRef: "g1" } });
    if (!r.ok) throw new Error(JSON.stringify(r));
    expect(r.sale.invoice ?? null).toBeNull();
  });
  it("switch off: merch without a guest goes on as today (walk-in)", async () => {
    const t = setup({ ...ALL, CART_GUEST_REQUIRED: "" });
    const r = await t.start({});
    expect(r.ok).toBe(true);
  });
});
