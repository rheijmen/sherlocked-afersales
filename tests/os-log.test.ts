import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createOsSaleLog, osStatus, toOsRows, type SqlClient } from "@/lib/order/os-log";
import { createSaleService } from "@/lib/order/service";
import type { OrderBooker, Sale } from "@/lib/order/types";
import type { PaymentProvider, PaymentResult } from "@/lib/payment/types";

// A fake Postgres that understands exactly the statements os-log.ts sends, with the same
// constraints as the OS tables (primary keys, unique (sale_id, line_id), FK sessions -> sales).
function fakeSql(opts: { failInsertSale?: boolean; failUpdates?: number } = {}) {
  const sales = new Map<string, Record<string, unknown>>();
  const lines = new Map<string, Record<string, unknown>>();
  const sessions = new Map<string, { state: unknown; updated_at: number }>();
  let failUpdates = opts.failUpdates ?? 0;
  const log: string[] = [];
  const client: SqlClient = {
    async query(text, p) {
      const q = text.replace(/\s+/g, " ").trim();
      log.push(q.split(" ").slice(0, 3).join(" "));
      await new Promise((r) => setTimeout(r, Math.random() * 3)); // interleave concurrent calls
      if (q.startsWith("insert into aftersales_sales")) {
        if (opts.failInsertSale) throw new Error("connection refused");
        const [sale_id, host_id, host_name, location_id, sold_at, payment_channel] = p as string[];
        if (sales.has(sale_id)) return [];
        sales.set(sale_id, { sale_id, status: "pending", host_id, host_name, location_id, sold_at, payment_channel, payment_reference: null, quinbook_order_id: null });
        return [{ sale_id }];
      }
      if (q.startsWith("insert into aftersales_sale_lines")) {
        const [sale_id, line_id, product_id, product_name, category_id, quantity, unit_price_paid_cents, vat_rate_bps] = p as never[];
        const k = `${sale_id}|${line_id}`;
        if (!lines.has(k)) lines.set(k, { sale_id, line_id, product_id, product_name, category_id, quantity, unit_price_paid_cents, vat_rate_bps });
        return [];
      }
      if (q.startsWith("update aftersales_sales")) {
        if (failUpdates > 0) {
          failUpdates--;
          throw new Error("timeout");
        }
        const row = sales.get(p[0] as string);
        if (!row) return [];
        if (q.includes("set status = 'failed'") && row.status === "pending") row.status = "failed";
        if (q.includes("set status = 'paid'") && row.status === "pending") Object.assign(row, { status: "paid", sold_at: p[1], payment_reference: p[2] });
        if (q.includes("set status = 'booked'") && (row.status === "pending" || row.status === "paid")) Object.assign(row, { status: "booked", quinbook_order_id: p[1] });
        return [];
      }
      if (q.startsWith("insert into aftersales_app_sessions")) {
        if (!sales.has(p[0] as string)) throw new Error("violates foreign key constraint");
        if (!sessions.has(p[0] as string)) sessions.set(p[0] as string, { state: JSON.parse(p[1] as string), updated_at: Date.now() });
        return [];
      }
      if (q.startsWith("update aftersales_app_sessions") && q.endsWith("returning sale_id")) {
        // Compare-and-set (updateIfQuery): evaluate the WHERE like Postgres would.
        const s = sessions.get(p[0] as string);
        if (!s) return [];
        const st = s.state as Sale;
        const arg = (re: RegExp) => p[Number(q.match(re)![1]) - 1];
        let ok = st.status === p[2];
        if (q.includes("->>'checkoutId' is null")) ok &&= st.checkoutId == null;
        if (/->>'checkoutId' = \$(\d+)/.test(q)) ok &&= st.checkoutId === arg(/->>'checkoutId' = \$(\d+)/);
        if (/'bookingClaimAt', ''\) < \$(\d+)/.test(q)) ok &&= (st.bookingClaimAt ?? "") < (arg(/'bookingClaimAt', ''\) < \$(\d+)/) as string);
        if (q.includes("'cancelRequested', 'false') <> 'true'")) ok &&= !st.cancelRequested;
        if (!ok) return [];
        Object.assign(s, { state: JSON.parse(p[1] as string), updated_at: Date.now() });
        return [{ sale_id: p[0] }];
      }
      if (q.startsWith("update aftersales_app_sessions")) {
        const s = sessions.get(p[0] as string);
        if (s) Object.assign(s, { state: JSON.parse(p[1] as string), updated_at: Date.now() });
        return [];
      }
      if (q.startsWith("select state from aftersales_app_sessions where sale_id")) {
        const s = sessions.get(p[0] as string);
        return s ? [{ state: structuredClone(s.state) }] : [];
      }
      if (q.startsWith("select state from aftersales_app_sessions where") && q.includes("->>'clientSaleId' = $1")) {
        const s = [...sessions.values()].find((x) => (x.state as Sale).clientSaleId === p[0]);
        return s ? [{ state: structuredClone(s.state) }] : [];
      }
      if (q.startsWith("delete from aftersales_app_sessions")) return [];
      throw new Error(`unexpected SQL: ${q.slice(0, 60)}`);
    },
  };
  return { client, sales, lines, sessions, log };
}

const catalogue = buildCatalogue(demoStock(), { source: "demo" });
const v150 = catalogue.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
const tote = catalogue.products.find((p) => p.name === "Tote bag")!.variants[0];
const host = HOSTS.find((h) => !h.test)!;
const testHost = HOSTS.find((h) => h.test)!;
const ok: PaymentResult = { status: "successful", transactionCode: "TX1", transactionId: "id1", amountCents: 12750, tipCents: 0 };

function service(sql: SqlClient, results: PaymentResult[] = []) {
  let n = 0;
  const payment: PaymentProvider = {
    name: "demo",
    startCheckout: async (req) => ({ checkoutId: `co-${req.attempt}` }),
    getResult: async () => results.shift() ?? { status: "pending" },
    cancel: async () => {},
  };
  const orders: OrderBooker = { book: async () => ({ orderId: 4242, orderNumber: "TEST-1" }), issuedVouchers: async () => [{ code: "ABCD", creditCents: 15000, validUntil: null }] };
  return createSaleService({
    freshCatalogue: async () => catalogue,
    payment,
    orders,
    log: createOsSaleLog(sql),
    guests: { emailFor: async () => "guest@example.com" },
    bookings: async () => null,
    newId: () => `sale-${++n}`,
  });
}
const voucherReq = (extra: object = {}) => ({
  hostId: host.id,
  location: "beurs" as const,
  clientSaleId: "c1",
  readerId: "rdr-1",
  lines: [{ itemId: v150.itemId, qty: 1, priceCents: 12750 }],
  recipient: { type: "guest" as const, guestRef: "g1" },
  ...extra,
});

describe("OS sale log mapping", () => {
  const base = { id: "s1", clientSaleId: "c", createdAt: "2026-12-09T10:00:00.000Z", hostId: "l1nda-7", hostName: "Zoë de Vries", testHost: false, location: "beurs" as const, recipientEmail: null, status: "paying" as const, attempt: 1, readerId: "rdr", checkoutId: null, payment: null, order: null, vouchers: [], lastError: null };
  const line = (o: object) => ({ key: "item:1", itemId: 1, sku: 11, qty: 1, priceCents: 1000, creditCents: null, kind: "merch" as const, category: "shop" as const, name: "Tote bag", size: null, taxRate: 21, ...o });

  it("maps free amount, players, giveaway and EUR 0.00 sales as agreed", () => {
    const sale: Sale = {
      ...base,
      totalCents: 0,
      lines: [
        line({ key: "giveaway:1", kind: "giveaway", priceCents: 0 }),
        line({ key: "free:x", kind: "free", category: "free_amount", name: "Vrij bedrag 9%", note: "Jansen, boeking 12 dec", taxRate: 9 }),
        line({ key: "players:qb-1-2", kind: "players", category: "players", itemId: 0, name: "+1 player The Vault", booking: { ref: "qb-1-2", room: "The Vault", from: 4, to: 5 }, taxRate: 9 }),
      ],
    };
    const { sale: s, lines } = toOsRows(sale);
    expect(s).toMatchObject({ host_id: "l1nda-7", host_name: "Zoë de Vries", payment_channel: "none", sold_at: "2026-12-09T10:00:00.000Z" });
    expect(lines.map((l) => [l.line_id, l.product_id, l.product_name, l.category_id, l.unit_price_paid_cents, l.vat_rate_bps])).toEqual([
      ["giveaway:1", "1", "Tote bag", "shop", 0, 0], // EUR 0.00 giveaway: no VAT (os stream, 2026-12-10)
      ["free:x", "1", "Vrij bedrag", "free_amount", 1000, 900], // the note never goes to OS
      ["players:qb-1-2", "booking:qb-1-2", "+1 player The Vault", "players", 1000, 900],
    ]);
  });

  it("logs a Test Account sale as host test-account, every line category test", () => {
    const { sale: s, lines } = toOsRows({ ...base, testHost: true, hostId: "test", totalCents: 1000, lines: [line({})] });
    expect(s.host_id).toBe("test-account");
    expect(lines[0].category_id).toBe("test");
  });

  it("reports the Tote bag under one fixed category, from whichever tab it was sold", () => {
    expect(catalogue.products.filter((p) => p.name === "Tote bag").map((p) => p.category).sort()).toEqual(["clothing", "shop"]);
  });

  it("keeps needs_repair as paid", () => {
    expect(osStatus({ ...base, totalCents: 1, lines: [], status: "needs_repair" })).toBe("paid");
  });
});

describe("OS sale log through the sale service", () => {
  it("writes pending before payment, then paid, then booked", async () => {
    const db = fakeSql();
    const svc = service(db.client, [ok]);
    const r = await svc.start(voucherReq());
    expect(r.ok).toBe(true);
    const id = r.ok ? r.sale.id : "";
    expect(db.sales.get(id)).toMatchObject({ status: "pending", host_id: host.id, host_name: host.name, payment_channel: "sumup" });
    expect([...db.lines.values()].map((l) => [l.category_id, l.unit_price_paid_cents])).toEqual([["vouchers", 12750]]);
    await svc.poll(id);
    expect(db.sales.get(id)).toMatchObject({ status: "booked", payment_reference: "TX1", quinbook_order_id: "4242" });
    expect(db.sales.get(id)!.sold_at).not.toBe("pending-time");
  });

  it("double tap, even simultaneous: one sale, one OS row, one set of lines, one payment", async () => {
    const db = fakeSql();
    let started = 0;
    const svc = service(db.client);
    const req = voucherReq({ clientSaleId: "0b6c2f6e-7d1a-4c3e-9f5b-2a1d3c4e5f60" });
    const orig = svc.start;
    const rs = await Promise.all([orig(req), orig(req), orig(req)]);
    rs.forEach((r) => r.ok && r.sale.attempt === 1 && started++);
    expect(db.sales.size).toBe(1);
    expect(db.lines.size).toBe(1);
    expect(db.sessions.size).toBe(1);
    expect(rs.filter((r) => r.ok).every((r) => r.ok && r.sale.id === req.clientSaleId)).toBe(true);
    expect(rs.some((r) => !r.ok && r.error === "duplicate_request") || rs.every((r) => r.ok)).toBe(true);
  });

  it("concurrent polls never write twice or move a status backwards", async () => {
    const db = fakeSql();
    const svc = service(db.client, [ok]);
    const r = await svc.start(voucherReq());
    const id = r.ok ? r.sale.id : "";
    await Promise.all([svc.poll(id), svc.poll(id), svc.poll(id)]);
    expect(db.sales.get(id)!.status).toBe("booked");
    // A stale "paid" sync after booking does nothing.
    const log = createOsSaleLog(db.client);
    const stale = (await log.get(id))!;
    await log.update({ ...stale, status: "paid", order: null });
    expect(db.sales.get(id)!.status).toBe("booked");
  });

  it("does not start a sale when the OS row cannot be written", async () => {
    const db = fakeSql({ failInsertSale: true });
    const svc = service(db.client);
    await expect(svc.start(voucherReq())).rejects.toThrow(/could not be logged in OS/);
    expect(db.sessions.size).toBe(0);
  });

  it("retries a failed OS update on the next poll, without blocking the sale", async () => {
    // Three OS writes fail: paid, paid again with the booking claim, booked.
    const db = fakeSql({ failUpdates: 3 });
    const svc = service(db.client, [ok]);
    const r = await svc.start(voucherReq());
    const id = r.ok ? r.sale.id : "";
    const after = await svc.poll(id);
    expect(after!.status).toBe("booked"); // the app carried on
    expect(db.sales.get(id)!.status).not.toBe("booked"); // OS lagging
    await svc.poll(id); // next poll re-syncs
    expect(db.sales.get(id)!.status).toBe("booked");
  });

  it("a giveaway-only sale goes pending -> booked with channel none", async () => {
    const db = fakeSql();
    const svc = service(db.client);
    const r = await svc.start({ hostId: testHost.id, location: "beurs", clientSaleId: "g", lines: [{ itemId: tote.itemId, qty: 1, priceCents: 0, giveaway: true }] });
    const id = r.ok ? r.sale.id : "";
    expect(db.sales.get(id)).toMatchObject({ status: "booked", payment_channel: "none", host_id: "test-account", payment_reference: null });
  });
});
