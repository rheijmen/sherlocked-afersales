// Builds the Quinbook voucher templates and their previews.
//
//   node scripts/voucher-templates/build.mjs
//
// 1. docs/voucher-templates/src/coupon.src.html -> coupon-a4-dark.html and coupon-a4-print.html
//    (same layout, two colour themes, logo embedded as a data URI).
// 2. preview/: the three templates filled with made-up sample values, plus PDF and PNG renders.
//
// No Quinbook calls. Needs Playwright with Chromium and pdftoppm (poppler) for the renders.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = join(root, 'docs', 'voucher-templates');
const previewDir = join(dir, 'preview');
mkdirSync(previewDir, { recursive: true });

const read = (p) => readFileSync(p, 'utf8');
const dataUri = (p) => 'data:image/svg+xml;base64,' + readFileSync(p).toString('base64');
const fill = (html, values) =>
  Object.entries(values).reduce((out, [key, value]) => out.split(key).join(value), html);

// --- 1. coupon variants -----------------------------------------------------

const themes = {
  dark: {
    '{{VARIANT_NAME}}': 'dark (faithful to the printed gift card)',
    '{{PAGE_BG}}': '#000000',
    '{{TEXT}}': '#ffffff',
    '{{HEADING}}': '#ffffff',
    '{{BODY}}': '#cdb98a',
    '{{MUTED}}': '#a8956a',
    '{{HIGHLIGHT}}': '#e3b031',
    '{{HIGHLIGHT_WEIGHT}}': 'normal',
    '{{GOLD_LINE}}': '#d4a843',
    '{{GOLD_TEXT}}': '#d4a843',
  },
  print: {
    '{{VARIANT_NAME}}': 'print-friendly (white page, low ink)',
    '{{PAGE_BG}}': '#ffffff',
    '{{TEXT}}': '#111111',
    '{{HEADING}}': '#111111',
    '{{BODY}}': '#222222',
    '{{MUTED}}': '#444444',
    '{{HIGHLIGHT}}': '#000000',
    '{{HIGHLIGHT_WEIGHT}}': 'bold',
    '{{GOLD_LINE}}': '#c79a2e',
    '{{GOLD_TEXT}}': '#8a6410',
  },
};

const couponSrc = read(join(dir, 'src', 'coupon.src.html'));
const logo = dataUri(join(dir, 'src', 'logo-gold.min.svg'));
for (const [name, theme] of Object.entries(themes)) {
  const html = fill(couponSrc, { ...theme, '{{LOGO_DATA_URI}}': logo });
  if (html.includes('{{')) throw new Error(`unfilled token in coupon variant ${name}`);
  writeFileSync(join(dir, `coupon-a4-${name}.html`), html);
}

// --- 2. previews with sample values (made up, no real guest data) ------------

const couponSample = {
  '[DISCOUNT]': '&euro; 150.00',
  '[CODE]': 'SAMPLE-7K4M-2Q9X',
  '[QRIMAGE]': dataUri(join(previewDir, 'sample-qr.svg')),
  '[VALIDTHRU]': '09-12-2029',
  '[ORDER_ID]': 'TEST-000000',
  '[ORDER_AT]': '09-12-2026',
};

// Stand-in for the blocks Quinbook injects itself; the real ones have Quinbook's own markup.
const orderTableMock = `
<table width="100%" cellpadding="6" cellspacing="0" border="0" style="border-collapse:collapse; font-family:Arial, sans-serif; font-size:14px;">
  <tr><th align="left" style="border-bottom:1px solid #999;">Item</th><th align="right" style="border-bottom:1px solid #999;">Qty</th><th align="right" style="border-bottom:1px solid #999;">Price</th></tr>
  <tr><td>Voucher SAMPLE Beurs voucher 150<br><span style="color:#666;">Code: SAMPLE-7K4M-2Q9X</span></td><td align="right">1</td><td align="right">&euro; 127.50</td></tr>
  <tr><td colspan="2" align="right"><b>Total</b></td><td align="right"><b>&euro; 127.50</b></td></tr>
</table>
<div style="font-family:Arial, sans-serif; font-size:11px; color:#888; padding-top:6px;">(sample block: Quinbook injects the real order table)</div>`;

const mailSample = {
  '*|FIRSTNAME|*': 'Sam',
  '*|LASTNAME|*': 'Sample',
  '*|ORDERID|*': 'TEST-000000',
  '*|ORDERTABLE|*': orderTableMock,
  '*|CUSTOMER_INFO|*': '<div style="font-family:Arial, sans-serif; font-size:14px;">Sam Sample<br>sam.sample@example.com</div>',
  '*|VENDORNAME|*': 'Sherlocked',
  '*|COMPANY.INFO_PHONE1|*': '+31 20 000 00 00',
  '*|COMPANY.INFO_EMAIL1|*': 'hello@sherlocked.nl',
  '*|ORDER.I_ORDER|*': '0000000',
};

const previews = {};
for (const name of Object.keys(themes)) {
  previews[`coupon-a4-${name}`] = fill(read(join(dir, `coupon-a4-${name}.html`)), couponSample);
}
previews['voucher-confirmation-email'] =
  '<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>Preview: voucher confirmation email</title></head><body style="margin:0; background-color:#000000;">' +
  fill(read(join(dir, 'voucher-confirmation-email.html')), mailSample) +
  '</body></html>';

for (const [name, html] of Object.entries(previews)) {
  if (/\[[A-Z_]{3,}\]|\*\|[A-Z_.0-9]+\|\*/.test(html)) throw new Error(`unfilled placeholder in preview ${name}`);
  writeFileSync(join(previewDir, `${name}.html`), html);
}

// --- 3. renders --------------------------------------------------------------

const { chromium } = require('playwright');
const browser = await chromium.launch();

for (const name of Object.keys(themes)) {
  const page = await browser.newPage();
  await page.goto(pathToFileURL(join(previewDir, `coupon-a4-${name}.html`)).href);
  const pdf = join(previewDir, `coupon-a4-${name}.pdf`);
  await page.pdf({ path: pdf, preferCSSPageSize: true, printBackground: true });
  await page.close();
  // A4 at 150 dpi: 1240 x 1754 px, i.e. the full 210 x 297 mm sheet including the page margin.
  const pages = execFileSync('pdfinfo', [pdf]).toString().match(/Pages:\s+(\d+)/)[1];
  if (pages !== '1') throw new Error(`${name}: coupon runs to ${pages} pages, must be 1`);
  execFileSync('pdftoppm', ['-r', '150', '-png', '-singlefile', pdf, join(previewDir, `coupon-a4-${name}`)]);
}

for (const [suffix, width, scale] of [['650', 700, 2], ['phone', 390, 2]]) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: scale });
  await page.goto(pathToFileURL(join(previewDir, 'voucher-confirmation-email.html')).href);
  await page.screenshot({ path: join(previewDir, `voucher-confirmation-email-${suffix}.png`), fullPage: true });
  await page.close();
}

await browser.close();
console.log('built templates and previews in', dir);
