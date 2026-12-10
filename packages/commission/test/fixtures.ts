// Fake data only. No real hosts, guests, orders or transactions.
import type { CommissionRule, Reversal, Sale, SaleLine } from '../src/types.ts';

export const RULES_TODAY: CommissionRule[] = [
  rule('r-vouchers-1', 'vouchers', 'amount', 1000, '2026-12-01'),
  rule('r-clothing-1', 'clothing', 'amount', 0, '2026-12-01'),
  rule('r-shop-1', 'shop', 'amount', 0, '2026-12-01'),
  rule('r-specials-1', 'specials', 'amount', 0, '2026-12-01'),
];

export function rule(
  ruleId: string,
  categoryId: string,
  type: 'amount' | 'percent',
  value: number,
  validFrom: string,
  extra: Partial<CommissionRule> = {},
): CommissionRule {
  return {
    ruleId,
    categoryId,
    type,
    value,
    validFrom,
    createdAt: `${validFrom}T08:00:00Z`,
    createdBy: 'test-manager',
    ...extra,
  };
}

export function voucherLine(lineId: string, credit: number, quantity = 1): SaleLine {
  return {
    lineId,
    productId: `TEST-VOUCHER-${credit}`,
    productName: `TEST- Voucher EUR ${credit}`,
    categoryId: 'vouchers',
    quantity,
    unitPricePaidCents: credit * 85, // guest pays 85%
    vatRateBps: 900,
  };
}

export function merchLine(lineId: string, categoryId: string, priceCents: number, quantity = 1): SaleLine {
  return {
    lineId,
    productId: `TEST-${categoryId.toUpperCase()}-${lineId}`,
    productName: `TEST- ${categoryId} item`,
    categoryId,
    quantity,
    unitPricePaidCents: priceCents,
    vatRateBps: 900,
  };
}

let seq = 0;
export function sale(hostId: string, soldAt: string, lines: SaleLine[], extra: Partial<Sale> = {}): Sale {
  seq += 1;
  return {
    saleId: `sale-${seq}`,
    status: 'booked',
    hostId,
    hostName: `Host ${hostId.toUpperCase()}`,
    locationId: 'secret-shop',
    soldAt,
    quinbookOrderId: `TEST-Q${seq}`,
    paymentReference: `TEST-SUMUP-${seq}`,
    paymentChannel: 'sumup',
    lines,
    ...extra,
  };
}

export function reversal(
  s: Sale,
  lineId: string,
  quantity: number,
  reversedAt: string,
  reason: 'refund' | 'cancellation' = 'refund',
): Reversal {
  seq += 1;
  return { reversalId: `rev-${seq}`, saleId: s.saleId, lineId, quantity, reversedAt, reason };
}
