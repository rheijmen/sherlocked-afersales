import type { ReportCategory } from "@/config/app";
import { DuplicateSaleError, type Sale, type SaleCondition, type SaleLog } from "./types";

// Sale log in the Sherlocked OS database (commission reporting) + durable in-flight sale state.
// Contract: docs/streams/os.md on stream/os ("Write contract", "Answers to the app stream",
// 2026-12-09). Tables (owned by OS migrations, the app never runs migrations):
//   aftersales_sales       (sale_id pk, status, host_id, host_name, location_id, sold_at,
//                           quinbook_order_id, payment_reference, payment_channel, created_at, updated_at)
//   aftersales_sale_lines  (sale_id, line_id unique, product_id, product_name, category_id,
//                           quantity, unit_price_paid_cents, vat_rate_bps)
//   aftersales_app_sessions("sale_id" text PRIMARY KEY, "state" jsonb NOT NULL,
//                           "updated_at" timestamptz DEFAULT now() NOT NULL; FK sale_id ->
//                           aftersales_sales(sale_id) ON DELETE CASCADE; index on updated_at)
//                           OS migration 0017, os stream draft PR 32 (Rik, 2026-12-09); not migrated yet.
//
// Rules: inserts are idempotent (ON CONFLICT DO NOTHING); a status never moves backwards and a
// booked row is never touched again; refunds are reversals (not written by the app yet).
// Everything here is behind OS_SALES_LOG_ENABLED (off by default); see runtime.ts.

/** The only thing this module needs from a database driver: one parameterised query. */
export interface SqlClient {
  query(text: string, params: unknown[]): Promise<Record<string, unknown>[]>;
}

export type OsStatus = "pending" | "paid" | "booked" | "failed";

/** App status -> OS status. needs_repair (paid, Quinbook failed) stays "paid": OS warns on it. */
export function osStatus(sale: Sale): OsStatus {
  switch (sale.status) {
    case "paying":
      return "pending";
    case "paid":
    case "needs_repair":
      return "paid";
    case "booked":
      return "booked";
    case "failed":
      return "failed";
  }
}

const TEST_HOST_ID = "test-account";

export type OsSaleRow = {
  sale_id: string;
  host_id: string;
  host_name: string;
  location_id: string;
  sold_at: string;
  payment_channel: "sumup" | "none";
};

export type OsLineRow = {
  sale_id: string;
  line_id: string;
  product_id: string;
  product_name: string;
  category_id: ReportCategory;
  quantity: number;
  unit_price_paid_cents: number;
  vat_rate_bps: number | null;
};

/** Pure mapping of a sale to the OS rows (agreed answers a-e with the os stream). */
export function toOsRows(sale: Sale): { sale: OsSaleRow; lines: OsLineRow[] } {
  return {
    sale: {
      sale_id: sale.id,
      host_id: sale.testHost ? TEST_HOST_ID : sale.hostId,
      host_name: sale.hostName,
      location_id: sale.location,
      // (a) creation time at pending; overwritten with the payment time at "paid".
      sold_at: sale.createdAt,
      // (b) a EUR 0.00 sale (giveaways only) has no payment.
      payment_channel: sale.totalCents > 0 ? "sumup" : "none",
    },
    lines: sale.lines.map((l) => ({
      sale_id: sale.id,
      line_id: l.key,
      // (c) players: no item of ours, the booking ref instead.
      product_id: l.kind === "players" ? `booking:${l.booking?.ref ?? ""}` : l.kind === "round" ? `room:${l.round?.iEvent ?? ""}` : String(l.itemId),
      // (e) the free-amount note never goes to OS; it stays on the Quinbook order.
      // A round: the room only, so OS can add them up; date and players are on the Quinbook order.
      product_name: l.kind === "free" ? "Vrij bedrag" : l.kind === "round" ? (l.round?.room ?? l.name) : `${l.name}${l.size ? ` · ${l.size}` : ""}`,
      // (d) every line of a Test Account sale is category "test".
      category_id: sale.testHost ? "test" : l.category,
      quantity: l.qty,
      unit_price_paid_cents: l.priceCents,
      // OS column is INTEGER NOT NULL (migration 0015). A EUR 0.00 giveaway has no VAT: 0. Unknown
      // groups never get here (refused at sale start, quote "tax_unknown"); null would fail the insert.
      vat_rate_bps: l.kind === "giveaway" ? 0 : l.taxRate == null ? null : Math.round(l.taxRate * 100),
    })),
  };
}

export class OsLogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OsLogError";
  }
}

/** Writes and advances one sale in aftersales_sales / aftersales_sale_lines. */
export function createOsWriter(sql: SqlClient, opts: { tips?: boolean } = {}) {
  /** Returns false when the sale already existed (nothing written). */
  async function insertPending(sale: Sale): Promise<boolean> {
    const { sale: s, lines } = toOsRows(sale);
    const inserted = await sql.query(
      `insert into aftersales_sales (sale_id, status, host_id, host_name, location_id, sold_at, payment_channel, created_at, updated_at)
       values ($1, 'pending', $2, $3, $4, $5, $6, now(), now())
       on conflict (sale_id) do nothing
       returning sale_id`,
      [s.sale_id, s.host_id, s.host_name, s.location_id, s.sold_at, s.payment_channel],
    );
    if (!inserted.length) return false;
    for (const l of lines) {
      await sql.query(
        `insert into aftersales_sale_lines (sale_id, line_id, product_id, product_name, category_id, quantity, unit_price_paid_cents, vat_rate_bps)
         values ($1, $2, $3, $4, $5, $6, $7, $8)
         on conflict (sale_id, line_id) do nothing`,
        [l.sale_id, l.line_id, l.product_id, l.product_name, l.category_id, l.quantity, l.unit_price_paid_cents, l.vat_rate_bps],
      );
    }
    return true;
  }

  /** Brings the OS row to the sale's current status. Idempotent; never moves a status backwards. */
  async function sync(sale: Sale) {
    const target = osStatus(sale);
    if (target === "pending") return;
    if (target === "failed") {
      await sql.query(`update aftersales_sales set status = 'failed', updated_at = now() where sale_id = $1 and status = 'pending'`, [sale.id]);
      return;
    }
    // paid (also on the way to booked, so payment time and reference are always written)
    if (sale.payment) {
      // tip_cents (OS migration, owned by OS) only with TIPS_ENABLED: before the column exists the
      // update must not name it. A tip counts once the Solo payment succeeded, also for needs_repair.
      const tip = opts.tips ? ", tip_cents = $4" : "";
      await sql.query(
        `update aftersales_sales set status = 'paid', sold_at = $2, payment_reference = $3${tip}, updated_at = now()
         where sale_id = $1 and status = 'pending'`,
        [sale.id, sale.paidAt ?? new Date().toISOString(), sale.payment.transactionCode, ...(opts.tips ? [sale.tipCents ?? 0] : [])],
      );
    }
    if (target === "booked" && (sale.order || !sale.lines.length)) {
      // From "paid", or straight from "pending" for a EUR 0.00 giveaway-only sale (b). A tip-only sale
      // is booked without a Quinbook order (quinbook_order_id stays null).
      await sql.query(
        `update aftersales_sales set status = 'booked', quinbook_order_id = $2, updated_at = now()
         where sale_id = $1 and status in ('pending', 'paid')`,
        [sale.id, sale.order ? String(sale.order.orderId) : null],
      );
    }
  }

  return { insertPending, sync };
}

/**
 * The stored state as a jsonb object. Root cause of the stuck EUR 1 sale (2026-12-15): postgres.js
 * sends a string parameter typed jsonb through JSON.stringify again, so `$2::jsonb` with
 * JSON.stringify(sale) stored a jsonb STRING ("{\"id\":...}"), on which state->>'status' is NULL.
 * Reads still worked (parse() accepts a string), every condition on the state never matched.
 * Writes now use $2::text::jsonb (an object); rows written before are read through this expression.
 */
export const STATE = "(case when jsonb_typeof(state) = 'string' then (state #>> '{}')::jsonb else state end)";

/**
 * Durable in-flight sale state in aftersales_app_sessions (replaces the in-memory log, which is
 * per serverless instance). The aftersales_sales row must exist first (foreign key), so this is
 * only used together with the OS writer (see createOsSaleLog).
 */
export function createSessionStore(sql: SqlClient) {
  const parse = (rows: Record<string, unknown>[]): Sale | null => {
    const raw = rows[0]?.state;
    if (!raw) return null;
    return (typeof raw === "string" ? JSON.parse(raw) : raw) as Sale;
  };
  return {
    async create(sale: Sale) {
      await sql.query(`insert into aftersales_app_sessions (sale_id, state, updated_at) values ($1, $2::text::jsonb, now()) on conflict (sale_id) do nothing`, [
        sale.id,
        JSON.stringify(sale),
      ]);
    },
    async update(sale: Sale) {
      await sql.query(`update aftersales_app_sessions set state = $2::text::jsonb, updated_at = now() where sale_id = $1`, [sale.id, JSON.stringify(sale)]);
    },
    /**
     * Compare-and-set on the existing state jsonb (no schema change): one UPDATE whose WHERE
     * re-checks the stored state, so of two overlapping requests exactly one wins.
     */
    async updateIf(sale: Sale, cond: SaleCondition): Promise<boolean> {
      const { text, params } = updateIfQuery(sale, cond);
      return (await sql.query(text, params)).length > 0;
    },
    async get(id: string) {
      return parse(await sql.query(`select state from aftersales_app_sessions where sale_id = $1`, [id]));
    },
    async findByClientSaleId(clientSaleId: string) {
      return parse(await sql.query(`select state from aftersales_app_sessions where ${STATE}->>'clientSaleId' = $1 limit 1`, [clientSaleId]));
    },
    /** The login notice: this host's booked sales of the last 7 days with an invoice still pending or failed. */
    async openInvoices(hostId: string) {
      const rows = await sql.query(
        `select state from aftersales_app_sessions
         where ${STATE}->>'hostId' = $1 and ${STATE}->>'status' = 'booked' and ${STATE}->'invoice'->>'status' in ('pending', 'failed')
           and updated_at > now() - interval '7 days'
         order by updated_at desc limit 10`,
        [hostId],
      );
      return rows.map((r) => parse([r])!).filter(Boolean);
    },
    /** Rounds the sweep still has to look at: not settled, or failed and not yet undone in Quinbook. */
    async openRounds(before: string) {
      const rows = await sql.query(
        `select state from aftersales_app_sessions
         where jsonb_typeof(${STATE}->'round') = 'object' and ${STATE}->>'createdAt' < $1
           and (${STATE}->>'status' in ('paying', 'paid') or (${STATE}->>'status' = 'failed' and ${STATE}->'round'->>'releasedAt' is null))
         order by updated_at limit 20`,
        [before],
      );
      return rows.map((r) => parse([r])!).filter(Boolean);
    },
    /** Voucher codes are kept only while a sale is in flight: drop state 7 days after it ended. */
    async purgeFinished(days = 7) {
      await sql.query(
        `delete from aftersales_app_sessions where updated_at < now() - ($1 || ' days')::interval and ${STATE}->>'status' in ('booked', 'failed')`,
        [String(days)],
      );
    },
  };
}

/**
 * SaleLog on the OS database: state in aftersales_app_sessions, reporting rows in
 * aftersales_sales/_lines.
 * - create: OS pending row first (if that fails the sale does not start: every sale must be tied
 *   to a host), then the session.
 * - update/get: the session is the source of truth for the app; the OS row is synced after every
 *   update, and again on every read while it lags (a failed sync is retried on the next poll and
 *   never blocks a sale whose card was already charged).
 */
export function createOsSaleLog(sql: SqlClient, opts: { onSyncError?: (saleId: string, e: unknown) => void; tips?: boolean } = {}): SaleLog {
  const os = createOsWriter(sql, { tips: opts.tips });
  const sessions = createSessionStore(sql);
  const synced = new Map<string, OsStatus>(); // per instance; only saves repeated no-op updates

  async function trySync(sale: Sale) {
    const target = osStatus(sale);
    if (synced.get(sale.id) === target) return;
    try {
      await os.sync(sale);
      synced.set(sale.id, target);
    } catch (e) {
      opts.onSyncError?.(sale.id, e);
    }
  }

  return {
    async create(sale) {
      let fresh: boolean;
      try {
        fresh = await os.insertPending(sale);
      } catch (e) {
        throw new OsLogError(`sale could not be logged in OS: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!fresh) throw new DuplicateSaleError(sale.id);
      await sessions.create(sale);
      synced.set(sale.id, "pending");
      void sessions.purgeFinished().catch(() => {});
    },
    async update(sale) {
      await sessions.update(sale);
      await trySync(sale);
    },
    async updateIf(sale, cond) {
      const ok = await sessions.updateIf(sale, cond);
      if (ok) await trySync(sale);
      return ok;
    },
    async get(id) {
      const sale = await sessions.get(id);
      if (sale) await trySync(sale);
      return sale;
    },
    findByClientSaleId: (c) => sessions.findByClientSaleId(c),
    openInvoices: (h) => sessions.openInvoices(h),
    openRounds: (b) => sessions.openRounds(b),
  };
}

/** The compare-and-set UPDATE for SaleLog.updateIf (exported for tests). */
export function updateIfQuery(sale: Sale, cond: SaleCondition): { text: string; params: unknown[] } {
  const params: unknown[] = [sale.id, JSON.stringify(sale), cond.status];
  const where = ["sale_id = $1", `${STATE}->>'status' = $3`];
  const param = (v: unknown) => {
    params.push(v);
    return "$" + params.length;
  };
  if (cond.checkoutId !== undefined) {
    where.push(cond.checkoutId === null ? `${STATE}->>'checkoutId' is null` : `${STATE}->>'checkoutId' = ` + param(cond.checkoutId));
  }
  // ISO timestamps compare as text; no claim ('') sorts before any time.
  if (cond.unclaimedBefore !== undefined) where.push(`coalesce(${STATE}->>'bookingClaimAt', '') < ` + param(cond.unclaimedBefore));
  if (cond.notCancelled) where.push(`coalesce(${STATE}->>'cancelRequested', 'false') <> 'true'`);
  if (cond.invoiceStatus !== undefined) where.push(`${STATE}->'invoice'->>'status' = ` + param(cond.invoiceStatus));
  if (cond.invoiceUnclaimedBefore !== undefined) where.push(`coalesce(${STATE}->'invoice'->>'claimAt', '') < ` + param(cond.invoiceUnclaimedBefore));
  return { text: "update aftersales_app_sessions set state = $2::text::jsonb, updated_at = now() where " + where.join(" and ") + " returning sale_id", params };
}
