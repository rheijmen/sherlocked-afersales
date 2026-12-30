import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { createTestPayments, _resetTestPaymentRateLimit, TEST_AMOUNT_CENTS } from "@/lib/test-payment";
import type { PaymentProvider, PaymentResult } from "@/lib/payment/types";

function fakeSql() {
  const sales = new Map<string, { status: string; host_id?: unknown; payment_reference?: unknown }>();
  const lines: Record<string, unknown>[] = [];
  const sessions = new Map<string, unknown>();
  const query = async (text: string, p: unknown[]) => {
    if (text.includes("insert into aftersales_sales")) {
      if (!sales.has(p[0] as string)) sales.set(p[0] as string, { status: "pending", host_id: p[1] });
      return [];
    }
    if (text.includes("insert into aftersales_sale_lines")) {
      lines.push({ sale_id: p[0], cents: p[1], text });
      return [];
    }
    if (text.startsWith("update aftersales_sales set status = 'failed'")) {
      const s = sales.get(p[0] as string);
      if (s?.status === "pending") s.status = "failed";
      return [];
    }
    if (text.startsWith("update aftersales_sales set status = 'paid'")) {
      const s = sales.get(p[0] as string);
      if (s?.status === "pending") Object.assign(s, { status: "paid", payment_reference: p[2] });
      return [];
    }
    if (text.includes("insert into aftersales_app_sessions") || text.startsWith("update aftersales_app_sessions")) {
      sessions.set(p[0] as string, JSON.parse(p[1] as string));
      return [];
    }
    if (text.startsWith("select state")) return sessions.has(p[0] as string) ? [{ state: sessions.get(p[0] as string) }] : [];
    throw new Error(`unexpected ${text}`);
  };
  return { sql: { query }, sales, lines, sessions };
}

function provider(result: PaymentResult) {
  const started: unknown[] = [];
  const p: PaymentProvider = {
    name: "sumup",
    startCheckout: async (req) => (started.push(req), { checkoutId: "rdr_X~ctid~co" }),
    getResult: async () => result,
    cancel: async () => {},
  };
  return { p, started };
}

const req = { hostId: "l1nda-7", hostName: "Host", location: "beurs", device: null, readerId: "rdr_ABCDEFGH12" };
let n = 0;
beforeEach(() => _resetTestPaymentRateLimit());

describe("Testbetaling EUR 1.00", () => {
  it("success: refunded once, audit row paid with SumUp code and refund status, category test, amount fixed", async () => {
    const db = fakeSql();
    const { p, started } = provider({ status: "successful", transactionCode: "TX1", transactionId: "abcdef12-3456", amountCents: 100, tipCents: 0 });
    const refund = vi.fn(async () => ({ ok: true as const }));
    const tp = createTestPayments({ sql: db.sql, payment: p, refund, newId: () => `test-${++n}` });
    const r = await tp.start(req);
    expect(r.ok).toBe(true);
    expect((started[0] as { amountCents: number; tips: boolean }).amountCents).toBe(TEST_AMOUNT_CENTS);
    expect((started[0] as { tips: boolean }).tips).toBe(false);
    expect(db.lines[0].text).toContain("'test'");
    const id = r.ok ? r.state.id : "";
    const s1 = await tp.poll(id);
    const s2 = await tp.poll(id);
    expect([s1?.status, s2?.status]).toEqual(["refunded", "refunded"]);
    expect(refund).toHaveBeenCalledTimes(1);
    expect(refund).toHaveBeenCalledWith("abcdef12-3456");
    expect(db.sales.get(id)).toMatchObject({ status: "paid", payment_reference: "TX1|refund:ok" });
  });
  it("refund fails: visible state refund_failed, logged, audit row says failed", async () => {
    const db = fakeSql();
    const { p } = provider({ status: "successful", transactionCode: "TX2", transactionId: "abcdef12-9999", amountCents: 100, tipCents: 0 });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const tp = createTestPayments({ sql: db.sql, payment: p, refund: async () => ({ ok: false, status: 409, detail: "not refundable" }), newId: () => `test-${++n}` });
    const r = await tp.start(req);
    const id = r.ok ? r.state.id : "";
    const s = await tp.poll(id);
    expect(s?.status).toBe("refund_failed");
    expect(s?.refund).toMatchObject({ ok: false, status: 409 });
    expect(db.sales.get(id)).toMatchObject({ payment_reference: "TX2|refund:failed:409" });
    expect(err.mock.calls.join(" ")).toContain("TEST_PAYMENT_REFUND_FAILED");
    err.mockRestore();
  });
  it("declined: failed, no refund", async () => {
    const db = fakeSql();
    const { p } = provider({ status: "failed", reason: "declined" });
    const refund = vi.fn();
    const tp = createTestPayments({ sql: db.sql, payment: p, refund, newId: () => `test-${++n}` });
    const r = await tp.start(req);
    const s = await tp.poll(r.ok ? r.state.id : "");
    expect(s?.status).toBe("failed");
    expect(refund).not.toHaveBeenCalled();
  });
  it("rate limit: one per tablet per minute", async () => {
    const db = fakeSql();
    const { p } = provider({ status: "pending" });
    let t = 1_000_000;
    const tp = createTestPayments({ sql: db.sql, payment: p, refund: async () => ({ ok: true }), now: () => new Date(t), newId: () => `test-${++n}` });
    expect((await tp.start(req)).ok).toBe(true);
    expect(await tp.start(req)).toMatchObject({ ok: false, error: "rate_limited" });
    expect((await tp.start({ ...req, readerId: "rdr_OTHER12345" })).ok).toBe(true); // other tablet
    t += 61_000;
    expect((await tp.start(req)).ok).toBe(true);
  });
});

describe("test payment switches", () => {
  afterEach(() => vi.unstubAllEnvs());
  const call = async (headers: Record<string, string> = { "x-aftersales-access": "ip" }) => {
    vi.resetModules();
    const { POST } = await import("@/app/api/test-payment/route");
    return POST(new Request("https://x/api/test-payment", { method: "POST", headers, body: JSON.stringify({ hostId: "test" }) }));
  };
  const on = () => {
    vi.stubEnv("TEST_PAYMENT_ENABLED", "1");
    vi.stubEnv("ORDERS_ENABLED", "1");
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("OS_SALES_LOG_ENABLED", "1");
    vi.stubEnv("DATABASE_URL", "postgres://x");
  };
  it.each([
    ["TEST_PAYMENT_ENABLED off", { TEST_PAYMENT_ENABLED: "" }, 503, "test_payment_disabled"],
    ["orders off", { ORDERS_ENABLED: "" }, 503, "orders_disabled"],
    ["gate off", { DEVICE_GATE: "off" }, 503, "test_payment_locked"],
    ["no OS log", { DATABASE_URL: "" }, 503, "durable_log_required"],
  ])("%s -> refused", async (_n, env, status, error) => {
    on();
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const res = await call();
    expect([res.status, (await res.json()).error]).toEqual([status, error]);
  });
  it("not passed through the access check -> 401", async () => {
    on();
    const res = await call({});
    expect(res.status).toBe(401);
  });
});

describe("payment_reference contract (os stream, 2026-12-10)", () => {
  it("a real sale's reference is the bare SumUp code, never suffixed", async () => {
    const { createOsWriter } = await import("@/lib/order/os-log");
    const calls: { text: string; p: unknown[] }[] = [];
    const w = createOsWriter({ query: async (text, p) => (calls.push({ text, p }), []) });
    await w.sync({ id: "s1", status: "booked", payment: { transactionCode: "TXREAL", transactionId: "t", tipCents: 0 }, paidAt: "2026-12-10T10:00:00Z", order: { orderId: 9 }, lines: [] } as never);
    const paid = calls.find((c) => c.text.includes("payment_reference"));
    expect(paid?.p[2]).toBe("TXREAL");
  });
  it("only the test payment suffixes, in the fixed format", async () => {
    const db = fakeSql();
    const ok = provider({ status: "successful", transactionCode: "TXT", transactionId: "abcdef12-0001", amountCents: 100, tipCents: 0 });
    const tp = createTestPayments({ sql: db.sql, payment: ok.p, refund: async () => ({ ok: true }), newId: () => `test-${++n}` });
    const r = await tp.start({ ...req, readerId: "rdr_FORMAT0001" });
    await tp.poll(r.ok ? r.state.id : "");
    expect(String(db.sales.get(r.ok ? r.state.id : "")?.payment_reference)).toMatch(/^TXT\|refund:(ok|failed:\d+)$/);
    expect(db.lines[0].text).toContain("'test'");
  });
});
