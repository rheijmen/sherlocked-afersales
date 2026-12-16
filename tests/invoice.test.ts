import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import { matchesCondition, type Sale, type SaleLog } from "@/lib/order/types";
import { afterAttempt, INVOICE_ROUND_MS, invoiceDue, newInvoiceState, parseInvoiceRequest, publicInvoice, retryRound } from "@/lib/order/invoice";
import { updateIfQuery } from "@/lib/order/os-log";
import { isNotReady, type InvoiceSender } from "@/lib/quinbook/invoice";
import { QuinbookError } from "@/lib/quinbook/client";
import type { ResendOutcome } from "@/lib/order/invoice";

// "Factuur mailen naar..." (Rik, 2026-12-16, INVOICE_EMAIL_ENABLED). Quinbook mocked: never called live.

describe("parsing the cart fields", () => {
  it("email only: no recipient PATCH", () => {
    expect(parseInvoiceRequest({ email: " Inkoop@Bedrijf.nl " })).toEqual({ ok: true, email: "Inkoop@Bedrijf.nl", recipient: null });
  });
  it("company fields map to Quinbook names; country defaults to NL with an address; VAT normalised", () => {
    expect(parseInvoiceRequest({ email: "a@b.nl", companyName: " Acme  BV ", vatId: "nl 8573.344.14 b02", address: "Damrak 1", zip: "1012 LG", city: "Amsterdam" })).toEqual({
      ok: true,
      email: "a@b.nl",
      recipient: { companyName: "Acme BV", ustId: "NL857334414B02", address1: "Damrak 1", zip: "1012 LG", city: "Amsterdam", country: "NL" },
    });
    expect(parseInvoiceRequest({ email: "a@b.nl", city: "Berlin", country: "de" })).toMatchObject({ recipient: { city: "Berlin", country: "DE" } });
    expect(parseInvoiceRequest({ email: "a@b.nl", companyName: "Acme", country: "DE" })).toMatchObject({ recipient: { companyName: "Acme" } }); // no address: no country
  });
  it("refusals", () => {
    expect(parseInvoiceRequest({ email: "nope" })).toEqual({ ok: false, problem: "invoice_email" });
    expect(parseInvoiceRequest(null)).toEqual({ ok: false, problem: "invoice_email" });
    expect(parseInvoiceRequest({ email: "a@b.nl", vatId: "123" })).toEqual({ ok: false, problem: "invoice_vat" });
    expect(parseInvoiceRequest({ email: "a@b.nl", city: "X", country: "NLD" })).toEqual({ ok: false, problem: "invoice_country" });
    expect(parseInvoiceRequest({ email: "a@b.nl", companyName: "x".repeat(101) })).toEqual({ ok: false, problem: "invoice_field" });
  });
});

describe("state machine", () => {
  const t0 = new Date("2026-12-16T12:00:00Z");
  const at = (s: number) => new Date(t0.getTime() + s * 1000);
  it("not ready: backoff 5/10/20/30 s, failed after ~65 s; sent clears the address", () => {
    let inv = newInvoiceState("a@b.nl", null);
    expect(invoiceDue(inv, t0)).toBe(true);
    inv = afterAttempt(inv, { kind: "not_ready" }, t0);
    expect([inv.status, inv.nextAttemptAt]).toEqual(["pending", at(5).toISOString()]);
    expect(invoiceDue(inv, at(4))).toBe(false);
    inv = afterAttempt(inv, { kind: "not_ready" }, at(5));
    expect(inv.nextAttemptAt).toBe(at(15).toISOString());
    inv = afterAttempt(inv, { kind: "not_ready" }, at(15));
    expect(inv.nextAttemptAt).toBe(at(35).toISOString());
    inv = afterAttempt(inv, { kind: "not_ready" }, at(35));
    expect(inv.nextAttemptAt).toBe(at(65).toISOString());
    const failed = afterAttempt(inv, { kind: "not_ready" }, new Date(t0.getTime() + INVOICE_ROUND_MS));
    expect([failed.status, failed.lastError]).toEqual(["failed", "not_ready"]);
    const sent = afterAttempt(inv, { kind: "sent" }, at(40));
    expect(sent).toMatchObject({ status: "sent", email: null, recipient: null, to: "a***@b.nl" });
  });
  it("max 3 manual retries; a pending one gets a fresh round", () => {
    let inv = afterAttempt(newInvoiceState("a@b.nl", null), { kind: "error", code: "http_500" }, t0);
    for (let i = 1; i <= 3; i++) {
      inv = retryRound(inv)!;
      expect(inv).toMatchObject({ status: "pending", manualRetries: i });
      inv = afterAttempt(inv, { kind: "error", code: "http_500" }, t0);
    }
    expect(retryRound(inv)).toBeNull();
    expect(publicInvoice(inv)).toMatchObject({ status: "failed", canRetry: false });
    const pending = { ...newInvoiceState("a@b.nl", null), roundStartedAt: t0.toISOString(), autoAttempts: 4, nextAttemptAt: at(60).toISOString() };
    expect(retryRound(pending)).toMatchObject({ status: "pending", autoAttempts: 0, roundStartedAt: null, nextAttemptAt: null, manualRetries: 0 });
  });
  it("the tablet never sees the full address", () => {
    expect(JSON.stringify(publicInvoice(newInvoiceState("inkoop@bedrijf.nl", { ustId: "NL1" })))).not.toMatch(/inkoop@|NL1/);
  });
  it("OS compare-and-set covers the invoice claim", () => {
    const { text, params } = updateIfQuery({ id: "s" } as Sale, { status: "booked", invoiceStatus: "pending", invoiceUnclaimedBefore: "2026-12-16T12:00:00Z" });
    expect(text).toContain("->'invoice'->>'status' = $4");
    expect(text).toContain("coalesce((case when jsonb_typeof(state) = 'string' then (state #>> '{}')::jsonb else state end)->'invoice'->>'claimAt', '') < $5");
    expect(params.slice(3)).toEqual(["pending", "2026-12-16T12:00:00Z"]);
  });
});

function setup(opts: { enabled?: boolean; resend?: ResendOutcome[]; patch?: ({ ok: true } | { ok: false; code: string })[] } = {}) {
  const catalogue = buildCatalogue(demoStock(), { source: "demo" });
  const merch = catalogue.products.find((p) => p.kind === "merch" && p.variants.some((v) => (v.stock ?? 1) > 0))!;
  const v = merch.variants.find((x) => (x.stock ?? 1) > 0)!;
  const host = HOSTS.find((h) => !h.test)!;
  const store = new Map<string, Sale>();
  const log: SaleLog = {
    create: async (s) => void store.set(s.id, structuredClone(s)),
    update: async (s) => void store.set(s.id, structuredClone(s)),
    updateIf: async (s, c) => {
      const cur = store.get(s.id);
      if (!cur || !matchesCondition(cur, c)) return false;
      store.set(s.id, structuredClone(s));
      return true;
    },
    get: async (id) => structuredClone(store.get(id) ?? null),
    findByClientSaleId: async () => null,
    openInvoices: async (h) => [...store.values()].filter((s) => s.hostId === h && s.status === "booked" && (s.invoice?.status === "pending" || s.invoice?.status === "failed")),
  };
  const calls: string[] = [];
  const resend = [...(opts.resend ?? [{ kind: "sent" }])];
  const patch = [...(opts.patch ?? [{ ok: true }])];
  const invoices: InvoiceSender = {
    patchRecipient: async (o, r, k) => (calls.push(`PATCH ${o} ${JSON.stringify(r)} ${k}`), patch.shift() ?? { ok: true }),
    resend: async (o, e, k) => (calls.push(`RESEND ${o} ${e} ${k}`), resend.shift() ?? { kind: "sent" }),
  };
  let clock = new Date("2026-12-16T12:00:00Z");
  const svc = createSaleService({
    freshCatalogue: async () => catalogue,
    payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "successful", transactionCode: "TX", transactionId: "t", amountCents: v.priceCents, tipCents: 0 }), cancel: async () => {} },
    orders: { book: async () => ({ orderId: 11942902, orderNumber: "N-1" }), issuedVouchers: async () => [] },
    log,
    guests: { emailFor: async () => null },
    bookings: async () => null,
    newId: () => "s1",
    now: () => clock,
    invoiceEnabled: () => opts.enabled ?? true,
    invoices,
  });
  const start = (invoice?: unknown) => svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: v.itemId, qty: 1, priceCents: v.priceCents }], readerId: "r", invoice: invoice as never });
  return { svc, store, calls, host, start, tick: (s: number) => (clock = new Date(clock.getTime() + s * 1000)) };
}

describe("Quinbook answers", () => {
  it("409 ERR_9999 on resend = not ready yet; anything else is an error", () => {
    expect(isNotReady(new QuinbookError("x", 409, "r", { code: "ERR_9999", message: "Invoice document is not yet available" }))).toBe(true);
    expect(isNotReady(new QuinbookError("x", 409, "r", { error: { code: "ERR_9999" } }))).toBe(true);
    expect(isNotReady(new QuinbookError("x", 409, "r", { code: "V2_ORDER_CHANGED" }))).toBe(false);
    expect(isNotReady(new QuinbookError("x", 500, "r", { code: "ERR_9999" }))).toBe(false);
  });
});

describe("sale flow", () => {
  it("switch off: a sale with an invoice address is refused before anything happens", async () => {
    const t = setup({ enabled: false });
    expect(await t.start({ email: "a@b.nl" })).toEqual({ ok: false, error: "invoice_disabled" });
    expect(t.store.size).toBe(0);
  });
  it("invalid fields are refused before the Solo", async () => {
    const t = setup();
    expect(await t.start({ email: "x" })).toEqual({ ok: false, error: "invoice_email" });
    expect(t.store.size).toBe(0);
  });
  it("email only: booked, then resend-invoice external at once, no PATCH", async () => {
    const t = setup();
    const r = await t.start({ email: "inkoop@bedrijf.nl" });
    if (!r.ok) throw new Error(JSON.stringify(r));
    const booked = (await t.svc.poll("s1"))!;
    // The booking request returns without the invoice call (the tablet hears "booked" sooner).
    expect([booked.status, booked.invoice?.status]).toEqual(["booked", "pending"]);
    expect(t.calls).toEqual([]);
    const s = (await t.svc.poll("s1"))!;
    expect(s.status).toBe("booked");
    expect(s.invoice).toMatchObject({ status: "sent", email: null, to: "in***op@bedrijf.nl" });
    expect(t.calls).toEqual(["RESEND 11942902 inkoop@bedrijf.nl invoice-s1-0-0"]);
  });
  it("company fields: PATCH once, resend waits through 'not yet available', sale stays booked throughout", async () => {
    const t = setup({ resend: [{ kind: "not_ready" }, { kind: "not_ready" }, { kind: "sent" }] });
    await t.start({ email: "a@b.nl", companyName: "Acme BV", vatId: "NL857334414B02" });
    await t.svc.poll("s1"); // books
    let s = (await t.svc.poll("s1"))!;
    expect([s.status, s.invoice?.status, s.invoice?.nextAttemptAt]).toEqual(["booked", "pending", "2026-12-16T12:00:05.000Z"]);
    s = (await t.svc.poll("s1"))!; // not due yet: no call
    expect(t.calls).toHaveLength(2);
    t.tick(5);
    s = (await t.svc.poll("s1"))!;
    t.tick(10);
    s = (await t.svc.poll("s1"))!;
    expect(s.invoice?.status).toBe("sent");
    expect(t.calls.filter((c) => c.startsWith("PATCH"))).toEqual(['PATCH 11942902 {"companyName":"Acme BV","ustId":"NL857334414B02"} invoice-recipient-s1-0']);
    expect(t.calls.filter((c) => c.startsWith("RESEND"))).toHaveLength(3);
    expect(s.status).toBe("booked");
  });
  it("PATCH fails: no resend (never a wrong invoice); retry repeats the PATCH", async () => {
    const t = setup({ patch: [{ ok: false, code: "http_500" }, { ok: true }] });
    await t.start({ email: "a@b.nl", companyName: "Acme BV" });
    await t.svc.poll("s1"); // books
    let s = (await t.svc.poll("s1"))!;
    expect(s).toMatchObject({ status: "booked", invoice: { status: "failed", lastError: "recipient_http_500" } });
    expect(t.calls.some((c) => c.startsWith("RESEND"))).toBe(false);
    const r = await t.svc.retryInvoice("s1", t.host.id);
    if (!r.ok) throw new Error(r.error);
    expect(r.sale.invoice).toMatchObject({ status: "sent", manualRetries: 1 });
    expect(t.calls.map((c) => c.split(" ")[0])).toEqual(["PATCH", "PATCH", "RESEND"]);
    s = (await t.svc.poll("s1"))!;
    expect(s.invoice?.status).toBe("sent");
  });
  it("still not ready after ~65 s: failed; only the sale's own host may retry", async () => {
    const t = setup({ resend: Array(10).fill({ kind: "not_ready" }) });
    await t.start({ email: "a@b.nl" });
    await t.svc.poll("s1"); // books
    await t.svc.poll("s1");
    for (const w of [5, 10, 20, 30]) {
      t.tick(w);
      await t.svc.poll("s1");
    }
    const s = t.store.get("s1")!;
    expect(s).toMatchObject({ status: "booked", invoice: { status: "failed", lastError: "not_ready" } });
    expect(await t.svc.retryInvoice("s1", "someone-else")).toEqual({ ok: false, error: "forbidden" });
    expect((await t.svc.openInvoices(t.host.id)).map((x) => x.id)).toEqual(["s1"]);
  });
  it("a claimed invoice is not sent twice by overlapping polls", async () => {
    const t = setup({ resend: [{ kind: "not_ready" }, { kind: "sent" }] });
    await t.start({ email: "a@b.nl" });
    await t.svc.poll("s1"); // books
    await t.svc.poll("s1");
    t.tick(5);
    await Promise.all([t.svc.poll("s1"), t.svc.poll("s1"), t.svc.poll("s1")]);
    expect(t.calls.filter((c) => c.startsWith("RESEND"))).toHaveLength(2);
  });
});
