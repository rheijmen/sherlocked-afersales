import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCommissionReport, monthPeriod } from '../src/index.ts';
import { RULES_TODAY, merchLine, reversal, rule, sale, voucherLine } from './fixtures.ts';

const JAN = monthPeriod(2027, 1);
const FEB = monthPeriod(2027, 2);

test('totals per host for a period', () => {
  const sales = [
    sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100), merchLine('2', 'clothing', 4500)]),
    sale('a', '2027-01-06T14:00:00Z', [voucherLine('1', 250, 2)]),
    sale('b', '2027-01-07T14:00:00Z', [voucherLine('1', 150)]),
    sale('b', '2027-02-01T10:00:00Z', [voucherLine('1', 200)]), // February: outside
  ];
  const r = buildCommissionReport(sales, [], RULES_TODAY, { period: JAN });
  assert.deepEqual(
    r.hosts.map((h) => [h.hostId, h.unitsByCategory, h.amountPaidCents, h.commissionCents]),
    [
      ['a', { vouchers: 3, clothing: 1 }, 8500 + 4500 + 2 * 21250, 3000],
      ['b', { vouchers: 1 }, 12750, 1000],
    ],
  );
  assert.deepEqual(r.totals, { amountPaidCents: 8500 + 4500 + 42500 + 12750, commissionCents: 4000 });
  assert.deepEqual(r.warnings, []);
});

test('filter by host', () => {
  const sales = [
    sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)]),
    sale('b', '2027-01-05T15:00:00Z', [voucherLine('1', 100)]),
  ];
  const r = buildCommissionReport(sales, [], RULES_TODAY, { period: JAN, hostId: 'b' });
  assert.deepEqual(r.hosts.map((h) => h.hostId), ['b']);
  assert.equal(r.entries.length, 1);
});

test('period boundary follows Amsterdam time', () => {
  const late = sale('a', '2027-01-31T22:30:00Z', [voucherLine('1', 100)]); // 23:30 CET on 31 Jan
  const after = sale('a', '2027-01-31T23:30:00Z', [voucherLine('1', 100)]); // 00:30 CET on 1 Feb
  assert.equal(buildCommissionReport([late, after], [], RULES_TODAY, { period: JAN }).totals.commissionCents, 1000);
  assert.equal(buildCommissionReport([late, after], [], RULES_TODAY, { period: FEB }).totals.commissionCents, 1000);
});

test('only booked sales earn commission; paid-not-booked is warned about', () => {
  const sales = [
    sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)], { status: 'pending' }),
    sale('a', '2027-01-05T14:01:00Z', [voucherLine('1', 100)], { status: 'failed' }),
    sale('a', '2027-01-05T14:02:00Z', [voucherLine('1', 100)], { status: 'paid', saleId: 'stuck' }),
    sale('a', '2027-01-05T14:03:00Z', [voucherLine('1', 100)]),
  ];
  const r = buildCommissionReport(sales, [], RULES_TODAY, { period: JAN });
  assert.equal(r.totals.commissionCents, 1000);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0]!, /stuck is paid but not booked/);
});

test('test category is excluded by default', () => {
  const sales = [sale('a', '2027-01-05T14:00:00Z', [merchLine('1', 'test', 100), voucherLine('2', 100)])];
  const r = buildCommissionReport(sales, [], [...RULES_TODAY, rule('t', 'test', 'amount', 500, '2026-01-01')], {
    period: JAN,
  });
  assert.equal(r.entries.length, 1);
  assert.equal(r.totals.commissionCents, 1000);
});

test('rule change: each sale keeps the rule of its own sale day', () => {
  const rules = [...RULES_TODAY, rule('r-vouchers-2', 'vouchers', 'amount', 1250, '2027-01-15')];
  const sales = [
    sale('a', '2027-01-14T14:00:00Z', [voucherLine('1', 100)]),
    sale('a', '2027-01-15T14:00:00Z', [voucherLine('1', 100)]),
  ];
  const r = buildCommissionReport(sales, [], rules, { period: JAN });
  assert.deepEqual(r.entries.map((e) => [e.commissionCents, e.ruleId]), [
    [1000, 'r-vouchers-1'],
    [1250, 'r-vouchers-2'],
  ]);
});

test('a frozen commission snapshot wins over the current rules', () => {
  const line = { ...voucherLine('1', 100), commission: { ruleId: 'old-rule', amountCents: 700 } };
  const r = buildCommissionReport([sale('a', '2027-01-05T14:00:00Z', [line])], [], RULES_TODAY, { period: JAN });
  assert.equal(r.totals.commissionCents, 700);
  assert.equal(r.entries[0]!.ruleId, 'old-rule');
});

test('full refund reverses the commission in the month of the refund', () => {
  const s = sale('a', '2027-01-20T14:00:00Z', [voucherLine('1', 200)]);
  const rev = reversal(s, '1', 1, '2027-02-03T10:00:00Z', 'refund');
  const jan = buildCommissionReport([s], [rev], RULES_TODAY, { period: JAN });
  const feb = buildCommissionReport([s], [rev], RULES_TODAY, { period: FEB });
  assert.equal(jan.totals.commissionCents, 1000);
  assert.equal(feb.totals.commissionCents, -1000);
  assert.equal(feb.totals.amountPaidCents, -17000);
  assert.deepEqual(feb.hosts[0]!.unitsByCategory, { vouchers: -1 });
  assert.equal(feb.entries[0]!.kind, 'refund');
});

test('reversalPeriod sale_date books the reversal against the original month', () => {
  const s = sale('a', '2027-01-20T14:00:00Z', [voucherLine('1', 200)]);
  const rev = reversal(s, '1', 1, '2027-02-03T10:00:00Z', 'cancellation');
  const jan = buildCommissionReport([s], [rev], RULES_TODAY, { period: JAN, reversalPeriod: 'sale_date' });
  assert.equal(jan.totals.commissionCents, 0);
  assert.equal(jan.hosts[0]!.unitsByCategory.vouchers, 0);
});

test('partial refunds of a multi-unit line net to exactly zero, also with percent rounding', () => {
  const rules = [rule('p', 'clothing', 'percent', 333, '2026-12-01')]; // 3.33%
  const s = sale('a', '2027-01-05T14:00:00Z', [merchLine('1', 'clothing', 4999, 3)]);
  // 3 x 4999 = 14997 x 3.33% = 499.40 -> 499
  const revs = [
    reversal(s, '1', 1, '2027-01-06T10:00:00Z'),
    reversal(s, '1', 1, '2027-01-07T10:00:00Z'),
    reversal(s, '1', 1, '2027-01-08T10:00:00Z'),
  ];
  const r = buildCommissionReport([s], revs, rules, { period: JAN });
  assert.equal(r.entries[0]!.commissionCents, 499);
  assert.deepEqual(r.entries.slice(1).map((e) => e.commissionCents), [-166, -167, -166]);
  assert.equal(r.totals.commissionCents, 0);
  assert.equal(r.totals.amountPaidCents, 0);
});

test('refunding more than was sold is skipped with a warning', () => {
  const s = sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)]);
  const revs = [reversal(s, '1', 1, '2027-01-06T10:00:00Z'), reversal(s, '1', 1, '2027-01-07T10:00:00Z')];
  const r = buildCommissionReport([s], revs, RULES_TODAY, { period: JAN });
  assert.equal(r.totals.commissionCents, 0);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0]!, /exceeds/);
});

test('reversal for an unknown or unbooked sale is warned about, not applied', () => {
  const unbooked = sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)], { status: 'failed' });
  const r = buildCommissionReport(
    [unbooked],
    [
      { reversalId: 'x', saleId: 'nope', lineId: '1', quantity: 1, reversedAt: '2027-01-06T10:00:00Z', reason: 'refund' },
      reversal(unbooked, '1', 1, '2027-01-06T10:00:00Z'),
    ],
    RULES_TODAY,
    { period: JAN },
  );
  assert.equal(r.entries.length, 0);
  assert.equal(r.warnings.length, 2);
});

test('manual "Paid" taps are flagged and counted', () => {
  const sales = [
    sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)], { paymentChannel: 'manual', paymentReference: null }),
    sale('a', '2027-01-06T14:00:00Z', [voucherLine('1', 100)]),
  ];
  const r = buildCommissionReport(sales, [], RULES_TODAY, { period: JAN });
  assert.equal(r.hosts[0]!.manualPaymentCount, 1);
  assert.deepEqual(r.entries[0]!.flags, ['manual_payment']);
  assert.equal(r.totals.commissionCents, 2000); // still earns commission; manager checks the flag
});

test('host renamed: latest name in the period is shown', () => {
  const sales = [
    sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)], { hostName: 'Old Name' }),
    sale('a', '2027-01-06T14:00:00Z', [voucherLine('1', 100)], { hostName: 'New Name' }),
  ];
  const r = buildCommissionReport(sales, [], RULES_TODAY, { period: JAN });
  assert.equal(r.hosts.length, 1);
  assert.equal(r.hosts[0]!.hostName, 'New Name');
});

test('duplicate saleId is counted once', () => {
  const s = sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 100)]);
  const r = buildCommissionReport([s, { ...s }], [], RULES_TODAY, { period: JAN });
  assert.equal(r.totals.commissionCents, 1000);
  assert.match(r.warnings.join(), /Duplicate saleId/);
});

test('giveaways (EUR 0.00 lines) earn no commission and are counted apart', () => {
  const rules = [...RULES_TODAY, rule('r-shop-10', 'shop', 'amount', 500, '2026-12-01')];
  const s = sale('a', '2027-01-05T14:00:00Z', [
    { ...merchLine('1', 'shop', 0, 2), productName: 'TEST- Tote bag' },
    voucherLine('2', 100),
    { ...voucherLine('3', 100), unitPricePaidCents: 0 },
  ], { paymentChannel: 'none', paymentReference: null });
  const r = buildCommissionReport([s], [], rules, { period: JAN });
  assert.equal(r.totals.commissionCents, 1000);
  assert.deepEqual(r.hosts[0]!.unitsByCategory, { vouchers: 1 });
  assert.equal(r.hosts[0]!.givenAwayUnits, 3);
  assert.equal(r.hosts[0]!.manualPaymentCount, 0);
  assert.deepEqual(r.entries.map((e) => e.flags), [['giveaway'], [], ['giveaway']]);
  const together = buildCommissionReport([s], [], rules, { period: JAN, separateGiveaways: false });
  assert.deepEqual(together.hosts[0]!.unitsByCategory, { shop: 2, vouchers: 2 });
  assert.equal(together.totals.commissionCents, 1000);
});

test('hosts whose id starts with test are left out, with their reversals', () => {
  const t = sale('test-account', '2027-01-05T14:00:00Z', [voucherLine('1', 100)]);
  const T = sale('TEST-2', '2027-01-05T15:00:00Z', [voucherLine('1', 100)]);
  const real = sale('l1nda-42', '2027-01-05T16:00:00Z', [voucherLine('1', 100)]);
  const r = buildCommissionReport([t, T, real], [reversal(t, '1', 1, '2027-01-06T10:00:00Z')], RULES_TODAY, { period: JAN });
  assert.deepEqual(r.hosts.map((h) => h.hostId), ['l1nda-42']);
  assert.deepEqual(r.warnings, []);
  const all = buildCommissionReport([t, real], [], RULES_TODAY, { period: JAN, excludeHostPrefixes: [] });
  assert.equal(all.hosts.length, 2);
});
