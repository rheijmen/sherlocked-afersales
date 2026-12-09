import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  CSV_EXCEL_NL,
  buildCommissionReport,
  detailTable,
  formatMoney,
  monthPeriod,
  summaryTable,
  toCsv,
} from '../src/index.ts';
import { RULES_TODAY, merchLine, reversal, sale, voucherLine } from './fixtures.ts';

const JAN = monthPeriod(2027, 1);

function report() {
  const s1 = sale('a', '2027-01-05T14:00:00Z', [voucherLine('1', 125), merchLine('2', 'clothing', 4500)], {
    saleId: 'S1',
    hostName: 'Host A',
    quinbookOrderId: 'TEST-Q1',
    paymentReference: 'TEST-TX1',
  });
  const s2 = sale('b', '2027-01-06T14:00:00Z', [voucherLine('1', 100)], {
    saleId: 'S2',
    hostName: 'Host B',
    quinbookOrderId: 'TEST-Q2',
    paymentReference: 'TEST-TX2',
  });
  const rev = { ...reversal(s2, '1', 1, '2027-01-07T09:00:00Z'), reversalId: 'R1' };
  return buildCommissionReport([s1, s2], [rev], RULES_TODAY, { period: JAN });
}

test('formatMoney', () => {
  assert.equal(formatMoney(10625), '106.25');
  assert.equal(formatMoney(-1000), '-10.00');
  assert.equal(formatMoney(5), '0.05');
  assert.equal(formatMoney(0, ','), '0,00');
  assert.throws(() => formatMoney(10.5));
});

test('summary CSV per host with a total row', () => {
  const csv = toCsv(summaryTable(report(), ['vouchers', 'clothing', 'shop']));
  assert.equal(
    csv,
    [
      'Period from,Period to,Host ID,Host,Vouchers (units),Clothing (units),Shop (units),Given away (units),Sales incl. VAT (EUR),Commission gross (EUR),Manual payments',
      '2027-01-01,2027-01-31,a,Host A,1,1,0,0,151.25,10.00,0',
      '2027-01-01,2027-01-31,b,Host B,0,0,0,0,0.00,0.00,0',
      '2027-01-01,2027-01-31,,TOTAL,1,1,0,0,151.25,10.00,0',
      '',
    ].join('\r\n'),
  );
});

test('detail CSV has one row per line and per reversal', () => {
  const csv = toCsv(detailTable(report()), { lineEnding: '\n' });
  const lines = csv.trimEnd().split('\n');
  assert.equal(lines.length, 1 + 4);
  assert.equal(
    lines[0],
    'Date,Time (UTC),Type,Host ID,Host,Location,Category,Product,Quantity,Paid incl. VAT (EUR),Commission gross (EUR),Rule,Payment channel,Payment reference,Quinbook order,Sale ID,Flags',
  );
  assert.equal(
    lines[1],
    '2027-01-05,2027-01-05T14:00:00Z,sale,a,Host A,secret-shop,Vouchers,TEST- Voucher EUR 125,1,106.25,10.00,r-vouchers-1,sumup,TEST-TX1,TEST-Q1,S1,',
  );
  assert.equal(
    lines[4],
    '2027-01-07,2027-01-07T09:00:00Z,refund,b,Host B,secret-shop,Vouchers,TEST- Voucher EUR 100,-1,-85.00,-10.00,r-vouchers-1,sumup,TEST-TX2,TEST-Q2,S2,',
  );
});

test('Dutch Excel preset: BOM, semicolons, comma decimals', () => {
  const csv = toCsv(summaryTable(report(), ['vouchers']), CSV_EXCEL_NL);
  assert.ok(csv.startsWith('﻿Period from;'));
  assert.match(csv, /;Host A;1;0;151,25;10,00;0\r\n/);
});

test('quoting and formula injection protection', () => {
  const csv = toCsv({
    columns: [
      { header: 'Name', type: 'text' },
      { header: 'Amount', type: 'money' },
    ],
    rows: [
      ['Doe, J.', 100],
      ['Say "hi"', -250],
      ['=HYPERLINK("x")', 0],
      ['-dash', null],
    ],
  }, { lineEnding: '\n' });
  assert.equal(
    csv,
    ['Name,Amount', '"Doe, J.",1.00', '"Say ""hi""",-2.50', `"'=HYPERLINK(""x"")",0.00`, "'-dash,", ''].join('\n'),
  );
});

test('negative money with comma decimals is quoted only when the delimiter is a comma', () => {
  const table = { columns: [{ header: 'A', type: 'money' as const }], rows: [[-1050]] };
  assert.equal(toCsv(table, { decimalSeparator: ',', lineEnding: '\n' }), 'A\n"-10,50"\n');
  assert.equal(toCsv(table, { decimalSeparator: ',', delimiter: ';', lineEnding: '\n' }), 'A\n-10,50\n');
});

test('includeCommission false leaves out every commission column (OS: no pay data)', () => {
  const r = report();
  const summary = toCsv(summaryTable(r, ['vouchers'], { includeCommission: false }));
  const detail = toCsv(detailTable(r, { includeCommission: false }));
  assert.doesNotMatch(summary + detail, /Commission|Rule|r-vouchers-1/);
  assert.equal(
    summary.split('\r\n')[1],
    '2027-01-01,2027-01-31,a,Host A,1,0,151.25,0',
  );
  assert.equal(detailTable(r, { includeCommission: false }).columns.length, 15);
});
