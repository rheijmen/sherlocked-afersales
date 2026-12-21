import type { SqlClient } from "@/lib/order/os-log";
import type { PaymentProvider } from "@/lib/payment/types";
import type { RefundResult } from "@/lib/sumup/refund";

// "Testbetaling € 1" (Rik, 2026-12-10): EUR 1.00 on this tablet's own Solo to check tablet + Solo +
// card, without Quinbook (no order, no voucher, no stock). After a successful payment it is refunded
// automatically. Audit trail in the OS sale log: one sale with one line in category "test" (excluded
// from commission and sales totals in OS), with the SumUp transaction code and the refund status in
// payment_reference. In-flight state (checkout id, refund) in aftersales_app_sessions.
//
// Switches: TEST_PAYMENT_ENABLED=1 AND ORDERS_ENABLED AND the access check passed (the route checks).
// The amount is fixed here; the client cannot set it.

export const TEST_AMOUNT_CENTS = 100;
export const RATE_LIMIT_MS = 60_000;

export type TestPaymentState = {
  kind: "test-payment";
  id: string;
  status: "paying" | "failed" | "refunded" | "refund_failed";
  hostId: string;
  hostName: string;
  location: string;
  device: string | null;
  readerId: string;
  checkoutId: string;
  transactionCode: string | null;
  transactionId: string | null;
  refund: { ok: boolean; status?: number; detail?: string } | null;
  error: string | null;
  createdAt: string;
};

export type TestPaymentDeps = {
  sql: SqlClient;
  payment: PaymentProvider;
  refund: (transactionId: string) => Promise<RefundResult>;
  now?: () => Date;
  newId?: () => string;
};

const lastStart = new Map<string, number>(); // rate limit per tablet (device name, else reader id)

export function createTestPayments(deps: TestPaymentDeps) {
  const now = deps.now ?? (() => new Date());
  const newId = deps.newId ?? (() => `test-${crypto.randomUUID()}`);

  async function save(s: TestPaymentState) {
    await deps.sql.query(`update aftersales_app_sessions set state = $2::text::jsonb, updated_at = now() where sale_id = $1`, [s.id, JSON.stringify(s)]);
  }

  async function load(id: string): Promise<TestPaymentState | null> {
    const rows = await deps.sql.query(`select state from aftersales_app_sessions where sale_id = $1`, [id]);
    const raw = rows[0]?.state;
    const s = (typeof raw === "string" ? JSON.parse(raw) : raw) as TestPaymentState | undefined;
    return s && s.kind === "test-payment" ? s : null;
  }

  async function start(req: { hostId: string; hostName: string; location: string; device: string | null; readerId: string }): Promise<{ ok: true; state: TestPaymentState } | { ok: false; error: "rate_limited"; retryAfterS: number }> {
    const key = req.device ?? req.readerId;
    const t = now().getTime();
    const prev = lastStart.get(key);
    if (prev && t - prev < RATE_LIMIT_MS) return { ok: false, error: "rate_limited", retryAfterS: Math.ceil((RATE_LIMIT_MS - (t - prev)) / 1000) };
    lastStart.set(key, t);

    const id = newId();
    const createdAt = now().toISOString();
    // Audit row first (before the Solo is touched): pending sale with one test line.
    await deps.sql.query(
      `insert into aftersales_sales (sale_id, status, host_id, host_name, location_id, sold_at, payment_channel, created_at, updated_at)
       values ($1, 'pending', $2, $3, $4, $5, 'sumup', now(), now()) on conflict (sale_id) do nothing`,
      [id, req.hostId, req.hostName, req.location, createdAt],
    );
    await deps.sql.query(
      `insert into aftersales_sale_lines (sale_id, line_id, product_id, product_name, category_id, quantity, unit_price_paid_cents, vat_rate_bps)
       values ($1, 'test:1', 'test-payment', 'Testbetaling', 'test', 1, $2, 0) on conflict (sale_id, line_id) do nothing`,
      [id, TEST_AMOUNT_CENTS],
    );
    let checkoutId: string;
    try {
      ({ checkoutId } = await deps.payment.startCheckout({
        saleId: id,
        attempt: 1,
        amountCents: TEST_AMOUNT_CENTS,
        currency: "EUR",
        description: "Sherlocked TEST-betaling (wordt teruggestort)",
        hostId: req.hostId,
        location: req.location,
        tips: false,
        readerId: req.readerId,
      }));
    } catch (e) {
      await deps.sql.query(`update aftersales_sales set status = 'failed', updated_at = now() where sale_id = $1 and status = 'pending'`, [id]);
      throw e;
    }
    const state: TestPaymentState = {
      kind: "test-payment",
      id,
      status: "paying",
      ...req,
      checkoutId,
      transactionCode: null,
      transactionId: null,
      refund: null,
      error: null,
      createdAt,
    };
    await deps.sql.query(`insert into aftersales_app_sessions (sale_id, state, updated_at) values ($1, $2::text::jsonb, now()) on conflict (sale_id) do nothing`, [id, JSON.stringify(state)]);
    return { ok: true, state };
  }

  /** Read the Solo result; after success refund once and record it. Idempotent across polls. */
  async function poll(id: string): Promise<TestPaymentState | null> {
    const s = await load(id);
    if (!s || s.status !== "paying") return s;
    if (s.refund) return s; // another poll is refunding right now: never refund twice
    const r = await deps.payment.getResult(s.checkoutId);
    if (r.status === "pending") return s;
    if (r.status === "failed") {
      s.status = "failed";
      s.error = r.reason;
      await deps.sql.query(`update aftersales_sales set status = 'failed', updated_at = now() where sale_id = $1 and status = 'pending'`, [id]);
      await save(s);
      return s;
    }
    s.transactionCode = r.transactionCode;
    s.transactionId = r.transactionId;
    // Mark paid (and the refund attempt) before calling SumUp, so a second poll never refunds twice.
    s.refund = { ok: false, detail: "pending" };
    await save(s);
    const refund = await deps.refund(r.transactionId).catch((e: unknown): RefundResult => ({ ok: false, status: 0, detail: e instanceof Error ? e.message : "error" }));
    s.refund = refund.ok ? { ok: true } : { ok: false, status: refund.status, detail: refund.detail };
    s.status = refund.ok ? "refunded" : "refund_failed";
    await deps.sql.query(
      `update aftersales_sales set status = 'paid', sold_at = $2, payment_reference = $3, updated_at = now() where sale_id = $1 and status = 'pending'`,
      [id, now().toISOString(), `${r.transactionCode}|refund:${refund.ok ? "ok" : `failed:${refund.status}`}`],
    );
    if (!refund.ok) console.error(`TEST_PAYMENT_REFUND_FAILED ${JSON.stringify({ id, sumup: r.transactionCode, status: refund.status, detail: refund.detail })}`);
    await save(s);
    return s;
  }

  return { start, poll, load };
}

/** Test hook. */
export function _resetTestPaymentRateLimit() {
  lastStart.clear();
}
