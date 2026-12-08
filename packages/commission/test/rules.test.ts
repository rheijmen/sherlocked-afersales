import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  commissionFor,
  currentRules,
  localDate,
  monthPeriod,
  ruleFor,
  ruleHistory,
  validateRule,
} from '../src/index.ts';
import { RULES_TODAY, merchLine, rule, voucherLine } from './fixtures.ts';

test('EUR 10 per voucher, whatever the voucher amount', () => {
  const r = ruleFor(RULES_TODAY, 'vouchers', '2026-12-15');
  assert.equal(r?.ruleId, 'r-vouchers-1');
  for (const credit of [100, 125, 150, 200, 225, 250]) {
    assert.equal(commissionFor(r, voucherLine('l', credit)), 1000);
  }
  assert.equal(commissionFor(r, voucherLine('l', 250, 3)), 3000);
});

test('no commission on clothing, home and specials', () => {
  for (const c of ['clothing', 'home', 'specials']) {
    assert.equal(commissionFor(ruleFor(RULES_TODAY, c, '2026-12-15'), merchLine('l', c, 4500, 2)), 0);
  }
});

test('category without any rule earns nothing', () => {
  assert.equal(ruleFor(RULES_TODAY, 'games', '2026-12-15'), null);
  assert.equal(commissionFor(null, merchLine('l', 'games', 3000)), 0);
});

test('no rule before the first validFrom', () => {
  assert.equal(ruleFor(RULES_TODAY, 'vouchers', '2026-11-30'), null);
});

test('valid-from: past sales keep the rule they were sold under', () => {
  const rules = [...RULES_TODAY, rule('r-vouchers-2', 'vouchers', 'amount', 1250, '2027-02-01')];
  assert.equal(ruleFor(rules, 'vouchers', '2027-01-31')?.value, 1000);
  assert.equal(ruleFor(rules, 'vouchers', '2027-02-01')?.value, 1250);
});

test('same validFrom: the later correction wins', () => {
  const rules = [
    rule('a', 'clothing', 'percent', 500, '2027-03-01', { createdAt: '2027-02-10T10:00:00Z' }),
    rule('b', 'clothing', 'percent', 300, '2027-03-01', { createdAt: '2027-02-20T10:00:00Z' }),
  ];
  assert.equal(ruleFor(rules, 'clothing', '2027-03-05')?.ruleId, 'b');
});

test('percent rule on gross price, rounded half away from zero per line', () => {
  const r = rule('p', 'clothing', 'percent', 500, '2027-01-01'); // 5%
  assert.equal(commissionFor(r, merchLine('l', 'clothing', 4500)), 225);
  assert.equal(commissionFor(r, merchLine('l', 'clothing', 4510)), 226); // 225.5 -> 226
  assert.equal(commissionFor(r, merchLine('l', 'clothing', 4500, 3)), 675);
});

test('percent rule on net price (excl. 9% VAT)', () => {
  const r = rule('p', 'vouchers', 'percent', 1000, '2027-01-01', { basis: 'net' }); // 10% of net
  // 8500 incl. 9% VAT -> 7798.17 net -> 779.82 -> 780
  assert.equal(commissionFor(r, voucherLine('l', 100)), 780);
});

test('currentRules and ruleHistory for the Settings screen', () => {
  const rules = [...RULES_TODAY, rule('r-vouchers-2', 'vouchers', 'amount', 1250, '2027-02-01')];
  const now = currentRules(rules, '2027-01-15');
  assert.deepEqual(
    now.map((r) => [r.categoryId, r.value]),
    [
      ['clothing', 0],
      ['home', 0],
      ['specials', 0],
      ['vouchers', 1000],
    ],
  );
  assert.deepEqual(
    ruleHistory(rules, 'vouchers').map((r) => r.ruleId),
    ['r-vouchers-2', 'r-vouchers-1'],
  );
});

test('validateRule accepts a correct future rule', () => {
  const r = rule('new', 'vouchers', 'amount', 1250, '2027-02-01');
  assert.deepEqual(validateRule(r, RULES_TODAY, { today: '2027-01-10', categories: ['vouchers', 'clothing'] }), []);
});

test('validateRule rejects backdating, bad values and duplicates', () => {
  const opts = { today: '2027-01-10' };
  assert.match(validateRule(rule('x', 'vouchers', 'amount', 1000, '2027-01-01'), [], opts).join(), /past/);
  assert.deepEqual(
    validateRule(rule('x', 'vouchers', 'amount', 1000, '2027-01-01'), [], { ...opts, allowBackdate: true }),
    [],
  );
  assert.match(validateRule(rule('x', 'vouchers', 'amount', 9.5, '2027-02-01'), [], opts).join(), /whole/);
  assert.match(validateRule(rule('x', 'vouchers', 'amount', -100, '2027-02-01'), [], opts).join(), /whole/);
  assert.match(validateRule(rule('x', 'vouchers', 'percent', 10001, '2027-02-01'), [], opts).join(), /100%/);
  assert.match(validateRule(rule('x', 'vouchers', 'amount', 1, '2027-2-1'), [], opts).join(), /YYYY-MM-DD/);
  assert.match(
    validateRule(rule('r-vouchers-1', 'vouchers', 'amount', 1, '2027-02-01'), RULES_TODAY, opts).join(),
    /Duplicate/,
  );
  assert.match(
    validateRule(rule('x', 'games', 'amount', 1, '2027-02-01'), [], { ...opts, categories: ['vouchers'] }).join(),
    /Unknown category/,
  );
});

test('localDate uses Amsterdam time, incl. DST', () => {
  assert.equal(localDate('2026-12-31T22:59:59Z'), '2026-12-31'); // 23:59 CET
  assert.equal(localDate('2026-12-31T23:00:00Z'), '2027-01-01'); // 00:00 CET
  assert.equal(localDate('2027-07-31T21:59:00Z'), '2027-07-31'); // 23:59 CEST
  assert.equal(localDate('2027-07-31T22:00:00Z'), '2027-08-01'); // 00:00 CEST
});

test('monthPeriod', () => {
  assert.deepEqual(monthPeriod(2027, 2), { from: '2027-02-01', to: '2027-02-28' });
  assert.deepEqual(monthPeriod(2028, 2), { from: '2028-02-01', to: '2028-02-29' });
  assert.deepEqual(monthPeriod(2027, 12), { from: '2027-12-01', to: '2027-12-31' });
});
