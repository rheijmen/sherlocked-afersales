export const BUSINESS_TIME_ZONE = 'Europe/Amsterdam';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const formatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Amsterdam calendar day ('YYYY-MM-DD') of a UTC instant. A sale at 23:30 UTC in winter belongs to the next day. */
export function localDate(instant: string): string {
  const d = new Date(instant);
  if (Number.isNaN(d.getTime())) throw new Error(`Invalid instant: ${instant}`);
  const parts = formatter.formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

export function assertDate(value: string, label = 'date'): void {
  if (!DATE_RE.test(value) || Number.isNaN(Date.parse(`${value}T00:00:00Z`))) {
    throw new Error(`Invalid ${label}: ${value} (expected YYYY-MM-DD)`);
  }
}

/** Inclusive period of Amsterdam calendar days. */
export interface Period {
  from: string;
  to: string;
}

export function inPeriod(date: string, period: Period): boolean {
  return date >= period.from && date <= period.to;
}

/** Calendar month as a Period, e.g. monthPeriod(2027, 1) -> 2027-01-01..2027-01-31. */
export function monthPeriod(year: number, month: number): Period {
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, '0')}` };
}
