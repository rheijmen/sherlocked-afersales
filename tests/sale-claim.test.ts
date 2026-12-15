import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { STATE, updateIfQuery } from "@/lib/order/os-log";
import { BOOKING_CLAIM_STALE_MS, createSaleService } from "@/lib/order/service";
import { matchesCondition, type OrderBooker, type Sale, type SaleLog } from "@/lib/order/types";
import type { PaymentProvider, PaymentResult } from "@/lib/payment/types";

// Security review 2026-12-15 (Medium): overlapping polls of one sale could book Quinbook twice or
// start two retries. Every transition is now a compare-and-set on the stored sale.

const catalogue = buildCatalogue(demoStock(), { source: "demo" });
const v150 = catalogue.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
const host = HOSTS.find((h) => !h.test)!;
const tick = () => new Promise((r) => setTimeout(r, Math.random() * 3));

function setup(result: (checkoutId: string) => PaymentResult, opts: { clock?: () => Date } = {}) {
  const store = new Map<string, Sale>();
  // Like the OS log: every call is async and interleaves; updateIf is atomic (one step, no await inside).
  const log: SaleLog = {
    create: async (s) => void store.set(s.id, structuredClone(s)),
    update: async (s) => (await tick(), void store.set(s.id, structuredClone(s))),
    updateIf: async (s, c) => {
      await tick();
      const cur = store.get(s.id);
      if (!cur || !matchesCondition(cur, c)) return false;
      store.set(s.id, structuredClone(s));
      return true;
    },
    get: async (id) => (await tick(), structuredClone(store.get(id) ?? null)),
    findByClientSaleId: async () => null,
  };
  const calls = { started: 0, cancelled: 0, booked: 0 };
  const payment: PaymentProvider = {
    name: "demo",
    startCheckout: async (req) => (await tick(), calls.started++, { checkoutId: `co-${req.attempt}` }),
    getResult: async (id) => (await tick(), result(id)),
    cancel: async () => void calls.cancelled++,
  };
  const orders: OrderBooker = {
    book: async () => (await tick(), calls.booked++, { orderId: 42, orderNumber: "TEST-42" }),
    issuedVouchers: async () => [],
  };
  const svc = createSaleService({
    freshCatalogue: async () => catalogue,
    payment,
    orders,
    log,
    guests: { emailFor: async () => "guest@example.com" },
    bookings: async () => null,
    newId: () => "sale-1",
    now: opts.clock,
  });
  const start = () =>
    svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: v150.itemId, qty: 1, priceCents: 12750 }], recipient: { type: "guest", guestRef: "g1" }, readerId: "rdr-1" });
  return { svc, calls, store, start };
}

const ok: PaymentResult = { status: "successful", transactionCode: "TX1", transactionId: "id1", amountCents: 12750, tipCents: 0 };

describe("atomic claim: overlapping polls", () => {
  it("a paid sale is booked exactly once, however many polls overlap", async () => {
    for (let round = 0; round < 20; round++) {
      const { svc, calls, store, start } = setup(() => ok);
      await start();
      const results = await Promise.all(Array.from({ length: 5 }, () => svc.poll("sale-1")));
      // A poll that lost the claim may still see "paid"; the next poll sees the booking.
      expect(results.every((r) => r && ["paid", "booked"].includes(r.status))).toBe(true);
      expect(calls.booked).toBe(1);
      expect(store.get("sale-1")!.status).toBe("booked");
    }
  });

  it("a decline starts exactly one retry, however many polls overlap", async () => {
    for (let round = 0; round < 20; round++) {
      let first = true;
      const { svc, calls, store, start } = setup(() => (first ? { status: "failed", reason: "declined" } : { status: "pending" }));
      await start();
      await Promise.all(Array.from({ length: 5 }, () => svc.poll("sale-1")));
      first = false;
      expect(calls.started).toBe(2);
      expect(store.get("sale-1")).toMatchObject({ status: "paying", attempt: 2, checkoutId: "co-2" });
    }
  });

  it("a cancel that lands while a poll reads a decline is never retried", async () => {
    for (let round = 0; round < 20; round++) {
      // co-1 declines; a retry (co-2) stays pending.
      const { svc, calls, store, start } = setup((id) => (id === "co-1" ? { status: "failed", reason: "declined" } : { status: "pending" }));
      await start();
      await Promise.all([svc.cancel("sale-1"), svc.poll("sale-1"), svc.poll("sale-1")]);
      await svc.poll("sale-1");
      const s = store.get("sale-1")!;
      // Either the cancel landed first (no retry, failed) or a retry won before it (cancel then refused).
      if (s.cancelRequested) {
        expect(calls.started).toBe(1);
        expect(s.status).toBe("failed");
      } else expect(calls.started).toBe(2);
    }
  });

  it("a fresh booking claim is respected; a stale one (crashed instance) is taken over", async () => {
    let t = Date.parse("2026-12-15T12:00:00Z");
    const { svc, calls, store, start } = setup(() => ok, { clock: () => new Date(t) });
    await start();
    const s = store.get("sale-1")!;
    store.set("sale-1", { ...s, status: "paid", bookingClaimAt: new Date(t).toISOString() });
    await svc.poll("sale-1");
    expect(calls.booked).toBe(0);
    t += BOOKING_CLAIM_STALE_MS + 1000;
    await svc.poll("sale-1");
    expect(calls.booked).toBe(1);
    expect(store.get("sale-1")!.status).toBe("booked");
  });
});

describe("updateIfQuery (OS session store)", () => {
  const sale = { id: "s1" } as Sale;
  it("one UPDATE ... RETURNING with the conditions in the WHERE", () => {
    const q = updateIfQuery(sale, { status: "paying", checkoutId: "co-1", notCancelled: true });
    expect(q.text).toBe(
      `update aftersales_app_sessions set state = $2::text::jsonb, updated_at = now() where sale_id = $1 and ${STATE}->>'status' = $3 and ${STATE}->>'checkoutId' = $4 and coalesce(${STATE}->>'cancelRequested', 'false') <> 'true' returning sale_id`,
    );
    expect(q.params).toEqual(["s1", JSON.stringify(sale), "paying", "co-1"]);
  });
  it("claims: no claim or a stale one; an empty checkout", () => {
    expect(updateIfQuery(sale, { status: "paid", unclaimedBefore: "2026-12-15T11:45:00.000Z" }).text).toContain(`coalesce(${STATE}->>'bookingClaimAt', '') < $4`);
    expect(updateIfQuery(sale, { status: "paying", checkoutId: null }).text).toContain(`${STATE}->>'checkoutId' is null`);
  });
});

describe("providerStatus: the tablet sees what SumUp said (2026-12-15)", () => {
  it("each poll carries SumUp's answer on the returned sale, never in the log", async () => {
    let r: PaymentResult = { status: "pending" };
    const { svc, store, start } = setup(() => r);
    await start();
    expect((await svc.poll("sale-1"))!.providerStatus).toBe("pending");
    r = ok;
    const s = await svc.poll("sale-1");
    expect(s).toMatchObject({ status: "booked", providerStatus: "successful" });
    expect(store.get("sale-1")!.providerStatus).toBeUndefined();
  });

  it("SumUp paid but the sale cannot be marked paid: an error in the log, provider still 'successful'", async () => {
    const { svc, store, start } = setup(() => ok);
    await start();
    // Simulate a write that never matches (the jsonb-string bug): updateIf always false.
    const err: unknown[] = [];
    const e0 = console.error;
    const w0 = console.warn;
    console.error = (...a: unknown[]) => void err.push(a[0]);
    console.warn = () => {};
    const s0 = store.get("sale-1")!;
    store.set("sale-1", { ...s0 });
    const broken = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "co-1" }), getResult: async () => ok, cancel: async () => {} },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [] },
      log: { create: async () => {}, update: async () => {}, updateIf: async () => false, get: async () => structuredClone(store.get("sale-1")!), findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "x",
    });
    const s = await broken.poll("sale-1");
    console.error = e0;
    console.warn = w0;
    expect(s).toMatchObject({ status: "paying", providerStatus: "successful" });
    expect(err).toContain("SumUp says paid but the sale could not be marked paid");
    expect(svc).toBeTruthy();
  });
});
