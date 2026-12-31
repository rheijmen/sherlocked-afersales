// Integration test against a real Postgres with the OS aftersales schema (drizzle 0015/0017),
// through postgres.js with prepare: false, exactly as src/lib/os-db.ts connects.
// Runs only when PG_TEST_URL is set (e.g. a local Postgres 16); skipped otherwise.
import postgres from "postgres";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createOsSaleLog, createSessionStore, type SqlClient } from "@/lib/order/os-log";
import { createSaleService } from "@/lib/order/service";
import type { PaymentResult } from "@/lib/payment/types";

const url = process.env.PG_TEST_URL;
const pg = url ? postgres(url, { prepare: false, max: 3, idle_timeout: 20 }) : null;
const sql: SqlClient = { query: (text, params) => pg!.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]> };

describe.skipIf(!url)("OS sale log on real Postgres (postgres.js, prepare: false)", () => {
  beforeEach(async () => {
    await pg!.unsafe("delete from aftersales_sales");
  });
  afterAll(async () => {
    await pg?.end();
  });

  it("a card sale goes paying -> paid -> booked", async () => {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
    let result: PaymentResult = { status: "pending" };
    let booked = 0;
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co-real-1" }), getResult: async () => result, cancel: async () => {} },
      orders: { book: async () => (booked++, { orderId: 7, orderNumber: "TEST-7" }), issuedVouchers: async () => [] },
      log: createOsSaleLog(sql),
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "11111111-2222-4333-8444-555555555555",
    });
    const host = HOSTS.find((h) => !h.test)!;
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "11111111-2222-4333-8444-555555555555", lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "rdr" });
    expect(r.ok).toBe(true);
    expect((await svc.poll("11111111-2222-4333-8444-555555555555"))!.status).toBe("paying");
    result = { status: "successful", transactionCode: "TX", transactionId: "id", amountCents: tote.priceCents, tipCents: 0 };
    const after = await svc.poll("11111111-2222-4333-8444-555555555555");
    expect(after!.status).toBe("booked");
    expect(booked).toBe(1);
    const rows = await pg!.unsafe("select status from aftersales_sales");
    expect(rows[0].status).toBe("booked");
  });

  function service(result: () => PaymentResult, booked: { n: number }) {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co-real-1" }), getResult: async () => result(), cancel: async () => {} },
      orders: { book: async () => (booked.n++, { orderId: 7, orderNumber: "TEST-7" }), issuedVouchers: async () => [] },
      log: createOsSaleLog(sql),
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "22222222-2222-4333-8444-555555555555",
    });
    const start = () =>
      svc.start({ hostId: HOSTS.find((h) => !h.test)!.id, location: "beurs", clientSaleId: "22222222-2222-4333-8444-555555555555", lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "rdr" });
    return { svc, start, priceCents: tote.priceCents };
  }

  it("stores the state as a jsonb object and finds a sale by its client id", async () => {
    const { svc, start } = service(() => ({ status: "pending" }), { n: 0 });
    await start();
    const rows = await pg!.unsafe("select jsonb_typeof(state) t, state->>'status' s from aftersales_app_sessions");
    expect(rows[0]).toEqual({ t: "object", s: "paying" });
    // A second tap with the same client id gets the same sale back (no duplicate_request).
    const again = await start();
    expect(again.ok && again.sale.id).toBe("22222222-2222-4333-8444-555555555555");
    expect(svc).toBeTruthy();
  });

  it("a row written the old way (jsonb string) still advances and is healed on the next write", async () => {
    const booked = { n: 0 };
    let paid = false;
    const { svc, start, priceCents } = service(() => (paid ? { status: "successful", transactionCode: "TX", transactionId: "id", amountCents: priceCents, tipCents: 0 } : { status: "pending" }), booked);
    await start();
    // Rewrite the session exactly as 2f80d2a/010e87b did: $2::jsonb with a JSON string.
    await pg!.unsafe("update aftersales_app_sessions set state = $2::jsonb where sale_id = $1", [
      "22222222-2222-4333-8444-555555555555",
      JSON.stringify((await createSessionStore(sql).get("22222222-2222-4333-8444-555555555555"))!),
    ]);
    expect((await pg!.unsafe("select jsonb_typeof(state) t from aftersales_app_sessions"))[0].t).toBe("string");
    paid = true;
    expect((await svc.poll("22222222-2222-4333-8444-555555555555"))!.status).toBe("booked");
    expect(booked.n).toBe(1);
    expect((await pg!.unsafe("select jsonb_typeof(state) t, state->>'status' s from aftersales_app_sessions"))[0]).toEqual({ t: "object", s: "booked" });
  });

  it("overlapping polls on real Postgres book exactly once", async () => {
    const booked = { n: 0 };
    let paid = false;
    const { svc, start, priceCents } = service(() => (paid ? { status: "successful", transactionCode: "TX", transactionId: "id", amountCents: priceCents, tipCents: 0 } : { status: "pending" }), booked);
    await start();
    paid = true;
    const warn = console.warn;
    console.warn = () => {};
    await Promise.all(Array.from({ length: 6 }, () => svc.poll("22222222-2222-4333-8444-555555555555")));
    console.warn = warn;
    expect(booked.n).toBe(1);
    expect((await pg!.unsafe("select status from aftersales_sales"))[0].status).toBe("booked");
  });

  it("tips: tip_cents written on the paid update; a tip-only sale is booked without an order", async () => {
    // Local test DB only: the column OS will add (ALTER TABLE ... ADD COLUMN tip_cents integer NOT NULL DEFAULT 0).
    await pg!.unsafe("alter table aftersales_sales add column if not exists tip_cents integer not null default 0");
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co-tip" }), getResult: async () => ({ status: "successful", transactionCode: "TX", transactionId: "id", amountCents: 500, tipCents: 0 }), cancel: async () => {} },
      orders: { book: async () => { throw new Error("no Quinbook for a tip"); }, issuedVouchers: async () => [] },
      log: createOsSaleLog(sql, { tips: true }),
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "33333333-2222-4333-8444-555555555555",
      tipsEnabled: true,
    });
    await svc.start({ hostId: HOSTS.find((h) => !h.test)!.id, location: "beurs", clientSaleId: "33333333-2222-4333-8444-555555555555", lines: [{ type: "tip", amountCents: 500 }], readerId: "rdr" });
    expect((await svc.poll("33333333-2222-4333-8444-555555555555"))!.status).toBe("booked");
    const row = (await pg!.unsafe("select status, tip_cents, quinbook_order_id from aftersales_sales"))[0];
    expect(row).toEqual({ status: "booked", tip_cents: 500, quinbook_order_id: null });
    expect((await pg!.unsafe("select count(*)::int as n from aftersales_sale_lines"))[0].n).toBe(0);
  });

  it("invoice step on real Postgres: CAS claim on state->invoice, then the login-notice query", async () => {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
    let resends = 0;
    const id = "22222222-2222-4333-8444-555555555555";
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co-inv" }), getResult: async () => ({ status: "successful", transactionCode: "TX", transactionId: "id", amountCents: tote.priceCents, tipCents: 0 }), cancel: async () => {} },
      orders: { book: async () => ({ orderId: 8, orderNumber: "TEST-8" }), issuedVouchers: async () => [] },
      log: createOsSaleLog(sql),
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => id,
      invoiceEnabled: () => true,
      invoices: { patchRecipient: async () => ({ ok: true }), resend: async () => (resends++, { kind: "error", code: "http_500" }) },
    });
    const host = HOSTS.find((h) => !h.test)!;
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: id, lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "rdr", invoice: { email: "inkoop@bedrijf.nl", companyName: "Acme" } });
    expect(r.ok).toBe(true);
    expect((await svc.poll(id))!.status).toBe("booked"); // books; the invoice follows on the next poll
    const s = (await svc.poll(id))!;
    expect(s.status).toBe("booked");
    expect(s.invoice?.status).toBe("failed");
    expect(resends).toBe(1);
    expect((await svc.openInvoices(host.id)).map((x) => x.id)).toEqual([id]);
    const retried = await svc.retryInvoice(id, host.id);
    expect(retried.ok && retried.sale.invoice?.manualRetries).toBe(1);
    expect(resends).toBe(2);
    // No OS column holds the address or VAT data; only the in-flight state does.
    const cols = await pg!.unsafe("select * from aftersales_sales where sale_id = $1", [id]);
    expect(JSON.stringify(cols)).not.toMatch(/inkoop|Acme/);
  });

  it("openRounds: only unfinished rounds older than the limit", async () => {
    await pg!.unsafe("delete from aftersales_app_sessions");
    const store = createSessionStore(sql);
    const old = "2026-12-31T10:00:00.000Z";
    const rows: [string, Record<string, unknown>][] = [
      ["a", { status: "paying", createdAt: old, round: {} }],
      ["b", { status: "paid", createdAt: old, round: {} }],
      ["c", { status: "failed", createdAt: old, round: {} }], // not released yet
      ["d", { status: "failed", createdAt: old, round: { releasedAt: old } }],
      ["e", { status: "booked", createdAt: old, round: {} }],
      ["f", { status: "paying", createdAt: old }], // an ordinary sale
      ["g", { status: "paying", createdAt: "2026-12-31T10:20:00.000Z", round: {} }], // too recent
    ];
    const uuid = (k: string) => `${k.repeat(8)}-2222-4333-8444-555555555555`;
    for (const [k] of rows) await pg!.unsafe("insert into aftersales_sales (sale_id, status, host_id, host_name, location_id, sold_at, payment_channel) values ($1, 'pending', 'h', 'TEST', 'beurs', now(), 'card')", [uuid(k)]);
    for (const [k, state] of rows) await pg!.unsafe("insert into aftersales_app_sessions (sale_id, state) values ($1, $2::text::jsonb)", [uuid(k), JSON.stringify({ id: uuid(k), ...state })]);
    const open = await store.openRounds("2026-12-31T10:15:00.000Z");
    expect(open.map((s) => s.id).sort()).toEqual([uuid("a"), uuid("b"), uuid("c")]);
    await pg!.unsafe("delete from aftersales_app_sessions");
  });
});
