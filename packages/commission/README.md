# @sherlocked/commission

Framework-agnostic host commission logic for After Sales: effective-dated rules per category, the commission report per host, and CSV export. No runtime dependencies, no I/O, no Quinbook or SumUp calls. Drops into Sherlocked OS or the Next.js host app.

Design and rationale: `docs/streams/os.md`.

```ts
import { buildCommissionReport, monthPeriod, summaryTable, detailTable, toCsv, CSV_EXCEL_NL } from '@sherlocked/commission';

const report = buildCommissionReport(sales, reversals, rules, { period: monthPeriod(2027, 1) });
const payrollCsv = toCsv(summaryTable(report, ['vouchers', 'clothing', 'home', 'specials']), CSV_EXCEL_NL);
const auditCsv = toCsv(detailTable(report), CSV_EXCEL_NL);
```

- Money is integer cents, instants are UTC ISO strings, calendar days are `YYYY-MM-DD` in Europe/Amsterdam.
- `summaryTable` / `detailTable` return a format-neutral table; an XLSX writer in the host project renders the same table (money cells are cents: write `cents / 100` with number format `0.00`).

## Run

```sh
npm install
npm test        # node --test with type stripping (Node >= 22.6)
npm run typecheck
```
