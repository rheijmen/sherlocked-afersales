import { inPeriod, localDate, type Period } from './dates.ts';
import { commissionFor, roundHalfAwayFromZero, ruleFor } from './rules.ts';
import type { CategoryId, CommissionRule, PaymentChannel, Reversal, Sale, SaleLine } from './types.ts';

/** One signed movement on a sale line: the sale itself (+) or a refund/cancellation (-). */
export interface CommissionEntry {
  kind: 'sale' | 'refund' | 'cancellation';
  /** Amsterdam day the entry counts in (see ReportOptions.reversalPeriod). */
  date: string;
  /** UTC instant of the sale or the reversal. */
  at: string;
  saleId: string;
  lineId: string;
  reversalId: string | null;
  hostId: string;
  hostName: string;
  locationId: string;
  quinbookOrderId: string | null;
  paymentReference: string | null;
  paymentChannel: PaymentChannel;
  categoryId: CategoryId;
  productName: string;
  /** Negative for reversals. */
  quantity: number;
  /** Amount the guest paid incl. VAT, cents. Negative for reversals. */
  amountPaidCents: number;
  /** Commission, cents. Negative for reversals. */
  commissionCents: number;
  ruleId: string | null;
  /** 'manual_payment' when the host confirmed payment by hand; 'giveaway' for a EUR 0.00 line. */
  flags: string[];
}

export interface HostTotal {
  hostId: string;
  hostName: string;
  /** Net units per category (sales minus reversals). */
  unitsByCategory: Record<CategoryId, number>;
  amountPaidCents: number;
  commissionCents: number;
  /** Sale entries confirmed with the manual "Paid" tap. */
  manualPaymentCount: number;
  /** Net units given away (EUR 0.00 lines), when ReportOptions.separateGiveaways is on. */
  givenAwayUnits: number;
}

export interface CommissionReport {
  period: Period;
  hostId: string | null;
  entries: CommissionEntry[];
  hosts: HostTotal[];
  totals: { amountPaidCents: number; commissionCents: number };
  /** Giveaways counted apart from unitsByCategory (ReportOptions.separateGiveaways). */
  separateGiveaways: boolean;
  /** Data problems a manager should look at; never silently dropped. */
  warnings: string[];
}

export interface ReportOptions {
  period: Period;
  /** Limit to one host. */
  hostId?: string;
  /**
   * Which period a refund/cancellation counts in.
   * 'reversal_date' (default): the period it happened in, so an already paid-out month is not reopened.
   * 'sale_date': the period of the original sale.
   */
  reversalPeriod?: 'reversal_date' | 'sale_date';
  /** Categories left out entirely. Default: ['test']. */
  excludeCategories?: readonly CategoryId[];
  /** Sales by hosts whose id starts with one of these (case-insensitive) are left out. Default: ['test']. */
  excludeHostPrefixes?: readonly string[];
  /**
   * Count EUR 0.00 lines (giveaways) apart in HostTotal.givenAwayUnits instead of in unitsByCategory.
   * Default true. Giveaways never earn commission either way (Rik, 2026-12-09).
   */
  separateGiveaways?: boolean;
}

/** All commission entries over the whole log, unfiltered by period. */
export function buildEntries(
  sales: readonly Sale[],
  reversals: readonly Reversal[],
  rules: readonly CommissionRule[],
  opts: Pick<ReportOptions, 'reversalPeriod' | 'excludeCategories' | 'excludeHostPrefixes'> = {},
): { entries: CommissionEntry[]; warnings: string[] } {
  const exclude = new Set(opts.excludeCategories ?? ['test']);
  const hostPrefixes = (opts.excludeHostPrefixes ?? ['test']).map((p) => p.toLowerCase());
  const isTestHost = (hostId: string) => hostPrefixes.some((p) => hostId.toLowerCase().startsWith(p));
  const reversalPeriod = opts.reversalPeriod ?? 'reversal_date';
  const entries: CommissionEntry[] = [];
  const warnings: string[] = [];

  const saleIndex = new Map<string, Sale>();
  const lineCommission = new Map<string, { commission: number; ruleId: string | null }>();
  const key = (saleId: string, lineId: string) => `${saleId}\u0000${lineId}`;

  for (const sale of sales) {
    if (saleIndex.has(sale.saleId)) {
      warnings.push(`Duplicate saleId ${sale.saleId}: second entry ignored`);
      continue;
    }
    saleIndex.set(sale.saleId, sale);
    if (isTestHost(sale.hostId)) continue;
    if (sale.status === 'paid') {
      warnings.push(`Sale ${sale.saleId} is paid but not booked in Quinbook: no commission until it is booked`);
    }
    if (sale.status !== 'booked') continue;

    const saleDate = localDate(sale.soldAt);
    for (const line of sale.lines) {
      if (exclude.has(line.categoryId)) continue;
      if (!Number.isInteger(line.quantity) || line.quantity < 1) {
        warnings.push(`Sale ${sale.saleId} line ${line.lineId}: invalid quantity ${line.quantity}, skipped`);
        continue;
      }
      const { commission, ruleId } = resolveLineCommission(line, rules, saleDate);
      lineCommission.set(key(sale.saleId, line.lineId), { commission, ruleId });
      entries.push(
        entry(sale, line, {
          kind: 'sale',
          date: saleDate,
          at: sale.soldAt,
          reversalId: null,
          quantity: line.quantity,
          amountPaidCents: line.unitPricePaidCents * line.quantity,
          commissionCents: commission,
          ruleId,
        }),
      );
    }
  }

  // Reversals per line in time order; commission is reversed cumulatively so that a
  // full reversal always nets the line to exactly zero, even with percent rounding.
  const byLine = new Map<string, Reversal[]>();
  for (const r of reversals) {
    const k = key(r.saleId, r.lineId);
    byLine.set(k, [...(byLine.get(k) ?? []), r]);
  }
  for (const [k, list] of byLine) {
    list.sort((a, b) => a.reversedAt.localeCompare(b.reversedAt) || a.reversalId.localeCompare(b.reversalId));
    const first = list[0]!;
    const sale = saleIndex.get(first.saleId);
    const line = sale?.lines.find((l) => l.lineId === first.lineId);
    if (sale && isTestHost(sale.hostId)) continue;
    if (!sale || !line) {
      warnings.push(`Reversal ${first.reversalId}: sale ${first.saleId} line ${first.lineId} not found, skipped`);
      continue;
    }
    if (exclude.has(line.categoryId)) continue;
    const lc = lineCommission.get(k);
    if (sale.status !== 'booked' || !lc) {
      warnings.push(`Reversal ${first.reversalId}: sale ${sale.saleId} is not booked, skipped`);
      continue;
    }
    let reversedQty = 0;
    let reversedCommission = 0;
    for (const r of list) {
      if (!Number.isInteger(r.quantity) || r.quantity < 1 || reversedQty + r.quantity > line.quantity) {
        warnings.push(
          `Reversal ${r.reversalId}: quantity ${r.quantity} exceeds what is left on sale ${sale.saleId} line ${line.lineId}, skipped`,
        );
        continue;
      }
      reversedQty += r.quantity;
      const cumulative = roundHalfAwayFromZero((lc.commission * reversedQty) / line.quantity);
      const commissionCents = -(cumulative - reversedCommission);
      reversedCommission = cumulative;
      entries.push(
        entry(sale, line, {
          kind: r.reason,
          date: reversalPeriod === 'sale_date' ? localDate(sale.soldAt) : localDate(r.reversedAt),
          at: r.reversedAt,
          reversalId: r.reversalId,
          quantity: -r.quantity,
          amountPaidCents: -(line.unitPricePaidCents * r.quantity),
          commissionCents: commissionCents === 0 ? 0 : commissionCents,
          ruleId: lc.ruleId,
          quinbookOrderId: r.quinbookOrderId ?? sale.quinbookOrderId,
          paymentReference: r.paymentReference ?? sale.paymentReference,
        }),
      );
    }
  }

  entries.sort((a, b) => a.at.localeCompare(b.at) || a.saleId.localeCompare(b.saleId) || a.lineId.localeCompare(b.lineId));
  return { entries, warnings };
}

/**
 * Commission for a booked line: the frozen snapshot if present, else the rule in force on the sale day.
 * A EUR 0.00 line (giveaway) never earns commission (Rik, 2026-12-09).
 */
export function resolveLineCommission(
  line: SaleLine,
  rules: readonly CommissionRule[],
  saleDate: string,
): { commission: number; ruleId: string | null } {
  if (line.commission) return { commission: line.commission.amountCents, ruleId: line.commission.ruleId };
  if (line.unitPricePaidCents === 0) return { commission: 0, ruleId: null };
  const rule = ruleFor(rules, line.categoryId, saleDate);
  return { commission: commissionFor(rule, line), ruleId: rule?.ruleId ?? null };
}

/** Commission report for the After Sales > Commission screen and its downloads. */
export function buildCommissionReport(
  sales: readonly Sale[],
  reversals: readonly Reversal[],
  rules: readonly CommissionRule[],
  opts: ReportOptions,
): CommissionReport {
  const { entries: all, warnings } = buildEntries(sales, reversals, rules, opts);
  const separateGiveaways = opts.separateGiveaways ?? true;
  const entries = all.filter(
    (e) => inPeriod(e.date, opts.period) && (opts.hostId === undefined || e.hostId === opts.hostId),
  );

  const hosts = new Map<string, HostTotal & { lastAt: string }>();
  for (const e of entries) {
    let h = hosts.get(e.hostId);
    if (!h) {
      h = {
        hostId: e.hostId,
        hostName: e.hostName,
        unitsByCategory: {},
        amountPaidCents: 0,
        commissionCents: 0,
        manualPaymentCount: 0,
        givenAwayUnits: 0,
        lastAt: e.at,
      };
      hosts.set(e.hostId, h);
    }
    if (e.at >= h.lastAt) {
      h.hostName = e.hostName; // latest name wins if a host was renamed
      h.lastAt = e.at;
    }
    if (separateGiveaways && e.flags.includes('giveaway')) h.givenAwayUnits += e.quantity;
    else h.unitsByCategory[e.categoryId] = (h.unitsByCategory[e.categoryId] ?? 0) + e.quantity;
    h.amountPaidCents += e.amountPaidCents;
    h.commissionCents += e.commissionCents;
    if (e.kind === 'sale' && e.flags.includes('manual_payment')) h.manualPaymentCount += 1;
  }

  const hostTotals: HostTotal[] = [...hosts.values()]
    .map(({ lastAt: _lastAt, ...h }) => h)
    .sort((a, b) => a.hostName.localeCompare(b.hostName, 'nl') || a.hostId.localeCompare(b.hostId));

  return {
    period: opts.period,
    hostId: opts.hostId ?? null,
    entries,
    hosts: hostTotals,
    totals: {
      amountPaidCents: hostTotals.reduce((s, h) => s + h.amountPaidCents, 0),
      commissionCents: hostTotals.reduce((s, h) => s + h.commissionCents, 0),
    },
    separateGiveaways,
    warnings,
  };
}

function entry(
  sale: Sale,
  line: SaleLine,
  e: Pick<
    CommissionEntry,
    'kind' | 'date' | 'at' | 'reversalId' | 'quantity' | 'amountPaidCents' | 'commissionCents' | 'ruleId'
  > &
    Partial<Pick<CommissionEntry, 'quinbookOrderId' | 'paymentReference'>>,
): CommissionEntry {
  return {
    saleId: sale.saleId,
    lineId: line.lineId,
    hostId: sale.hostId,
    hostName: sale.hostName,
    locationId: sale.locationId,
    quinbookOrderId: sale.quinbookOrderId,
    paymentReference: sale.paymentReference,
    paymentChannel: sale.paymentChannel,
    categoryId: line.categoryId,
    productName: line.productName,
    flags: [
      ...(sale.paymentChannel === 'manual' ? ['manual_payment'] : []),
      ...(line.unitPricePaidCents === 0 ? ['giveaway'] : []),
    ],
    ...e,
  };
}
