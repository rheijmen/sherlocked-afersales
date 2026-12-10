import type { CommissionReport } from './report.ts';
import type { CategoryId } from './types.ts';

/**
 * Format-neutral table: the CSV writer below and any XLSX writer (e.g. exceljs or SheetJS
 * in the host project) render the same columns and rows. Money cells hold integer cents;
 * an XLSX writer should store cents / 100 as a number with format '0.00'.
 */
export type ColumnType = 'text' | 'int' | 'money' | 'date';
export type Cell = string | number | null;

export interface Column {
  header: string;
  type: ColumnType;
}

export interface Table {
  columns: Column[];
  rows: Cell[][];
}

const CATEGORY_LABELS: Record<string, string> = {
  players: 'Players',
  vouchers: 'Vouchers',
  clothing: 'Clothing',
  shop: 'Shop',
  specials: 'Specials',
  free_amount: 'Free amount',
};

function categoryLabel(c: CategoryId): string {
  return CATEGORY_LABELS[c] ?? c;
}

/**
 * One row per host: totals for the period. This is the sheet for payroll.
 * `categories` fixes the unit columns (and their order); defaults to all categories seen.
 */
export interface TableOptions {
  /**
   * Include commission amounts. Default true. Sherlocked OS passes false: no pay data in OS
   * (Rik, 2026-12-08); OS shows counts and the euros are worked out outside OS.
   */
  includeCommission?: boolean;
}

export function summaryTable(
  report: CommissionReport,
  categories?: readonly CategoryId[],
  options: TableOptions = {},
): Table {
  const withCommission = options.includeCommission ?? true;
  const cats =
    categories ?? [...new Set(report.hosts.flatMap((h) => Object.keys(h.unitsByCategory)))].sort();
  const columns: Column[] = [
    { header: 'Period from', type: 'date' },
    { header: 'Period to', type: 'date' },
    { header: 'Host ID', type: 'text' },
    { header: 'Host', type: 'text' },
    ...cats.map((c): Column => ({ header: `${categoryLabel(c)} (units)`, type: 'int' })),
    ...(report.separateGiveaways ? [{ header: 'Given away (units)', type: 'int' } as Column] : []),
    { header: 'Sales incl. VAT (EUR)', type: 'money' },
    ...(withCommission ? [{ header: 'Commission gross (EUR)', type: 'money' } as Column] : []),
    { header: 'Manual payments', type: 'int' },
  ];
  const rows: Cell[][] = report.hosts.map((h) => [
    report.period.from,
    report.period.to,
    h.hostId,
    h.hostName,
    ...cats.map((c) => h.unitsByCategory[c] ?? 0),
    ...(report.separateGiveaways ? [h.givenAwayUnits] : []),
    h.amountPaidCents,
    ...(withCommission ? [h.commissionCents] : []),
    h.manualPaymentCount,
  ]);
  rows.push([
    report.period.from,
    report.period.to,
    null,
    'TOTAL',
    ...cats.map((c) => report.hosts.reduce((s, h) => s + (h.unitsByCategory[c] ?? 0), 0)),
    ...(report.separateGiveaways ? [report.hosts.reduce((s, h) => s + h.givenAwayUnits, 0)] : []),
    report.totals.amountPaidCents,
    ...(withCommission ? [report.totals.commissionCents] : []),
    report.hosts.reduce((s, h) => s + h.manualPaymentCount, 0),
  ]);
  return { columns, rows };
}

/** One row per sale line or reversal: the audit trail behind the summary. */
export function detailTable(report: CommissionReport, options: TableOptions = {}): Table {
  const withCommission = options.includeCommission ?? true;
  const columns: Column[] = [
    { header: 'Date', type: 'date' },
    { header: 'Time (UTC)', type: 'text' },
    { header: 'Type', type: 'text' },
    { header: 'Host ID', type: 'text' },
    { header: 'Host', type: 'text' },
    { header: 'Location', type: 'text' },
    { header: 'Category', type: 'text' },
    { header: 'Product', type: 'text' },
    { header: 'Quantity', type: 'int' },
    { header: 'Paid incl. VAT (EUR)', type: 'money' },
    ...(withCommission
      ? [
          { header: 'Commission gross (EUR)', type: 'money' } as Column,
          { header: 'Rule', type: 'text' } as Column,
        ]
      : []),
    { header: 'Payment channel', type: 'text' },
    { header: 'Payment reference', type: 'text' },
    { header: 'Quinbook order', type: 'text' },
    { header: 'Sale ID', type: 'text' },
    { header: 'Flags', type: 'text' },
  ];
  const rows: Cell[][] = report.entries.map((e) => [
    e.date,
    e.at,
    e.kind,
    e.hostId,
    e.hostName,
    e.locationId,
    categoryLabel(e.categoryId),
    e.productName,
    e.quantity,
    e.amountPaidCents,
    ...(withCommission ? [e.commissionCents, e.ruleId] : []),
    e.paymentChannel,
    e.paymentReference,
    e.quinbookOrderId,
    e.saleId,
    e.flags.join(' '),
  ]);
  return { columns, rows };
}

export interface CsvOptions {
  delimiter?: ',' | ';' | '\t';
  decimalSeparator?: '.' | ',';
  /** Prepend a UTF-8 byte order mark so Excel reads accents correctly. */
  bom?: boolean;
  lineEnding?: '\r\n' | '\n';
}

/** RFC 4180 defaults: comma, dot decimals, CRLF, no BOM. */
export const CSV_STANDARD: CsvOptions = { delimiter: ',', decimalSeparator: '.', bom: false, lineEnding: '\r\n' };
/** Opens directly in Dutch Excel: semicolon, comma decimals, BOM. */
export const CSV_EXCEL_NL: CsvOptions = { delimiter: ';', decimalSeparator: ',', bom: true, lineEnding: '\r\n' };

export function formatMoney(cents: number, decimalSeparator: '.' | ',' = '.'): string {
  if (!Number.isInteger(cents)) throw new Error(`Money must be integer cents, got ${cents}`);
  const sign = cents < 0 ? '-' : '';
  const abs = Math.abs(cents);
  return `${sign}${Math.floor(abs / 100)}${decimalSeparator}${String(abs % 100).padStart(2, '0')}`;
}

/** Text that a spreadsheet would run as a formula is prefixed with an apostrophe. */
function neutralizeFormula(s: string): string {
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

export function toCsv(table: Table, options: CsvOptions = {}): string {
  const o = { ...CSV_STANDARD, ...options } as Required<CsvOptions>;
  const quote = (raw: string): string =>
    raw.includes(o.delimiter) || /["\r\n]/.test(raw) ? `"${raw.replace(/"/g, '""')}"` : raw;

  const render = (cell: Cell, type: ColumnType): string => {
    if (cell === null || cell === undefined) return '';
    if (type === 'money') return quote(formatMoney(Number(cell), o.decimalSeparator));
    if (type === 'int') return String(cell);
    return quote(neutralizeFormula(String(cell)));
  };

  const lines = [
    table.columns.map((c) => quote(neutralizeFormula(c.header))).join(o.delimiter),
    ...table.rows.map((row) => row.map((cell, i) => render(cell, table.columns[i]?.type ?? 'text')).join(o.delimiter)),
  ];
  return (o.bom ? '﻿' : '') + lines.join(o.lineEnding) + o.lineEnding;
}
