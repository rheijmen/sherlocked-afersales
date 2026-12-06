// s2: read-only. Shows what a sale made in the SumUp POS exposes by API:
// item lines, the person who rang it up, tips, receipt data, guest email.
// Reads both the Transactions API (payment view) and the Sales API (business view).
// Writes a redacted result to out/s2-transactions.json; card data, emails,
// locations and device ids are masked or dropped.
//
// Run: node scripts/phase0/s2-list-transactions.mjs [--limit 10] [--details 5]
// Endpoints (all GET, read-only):
//   /v2.1/merchants/{code}/transactions/history  https://developer.sumup.com/api/transactions/list
//   /v2.1/merchants/{code}/transactions?id=      https://developer.sumup.com/api/transactions/get
//   /v1.1/receipts/{id}?mid=                     https://developer.sumup.com/api/receipts/get
//   /v1.0/merchants/{code}/sales                 https://developer.sumup.com/api/sales/list
//   /v1.0/merchants/{code}/sales/{sale_id}       https://developer.sumup.com/api/sales/get

import { api, arg, ensureProxyEnv, keyPaths, merchantCode, redact, save } from "./sumup-lib.mjs";
ensureProxyEnv();

const limit = Number(arg("limit", 10));
const details = Number(arg("details", 5));
const code = await merchantCode();
const short = (s) => (typeof s === "string" ? s.slice(0, 8) + "..." : s);

// --- Transactions API ---
const hist = await api("GET", `/v2.1/merchants/${code}/transactions/history`, { query: { limit, order: "descending" } });
const histItems = hist.json?.items ?? [];

const full = [];
const receipts = [];
for (const t of histItems.slice(0, details)) {
  const id = t.transaction_id ?? t.id;
  const tx = await api("GET", `/v2.1/merchants/${code}/transactions`, { query: { id } });
  if (tx.status === 200) full.push(tx.json);
  const rc = await api("GET", `/v1.1/receipts/${id}`, { query: { mid: code } });
  receipts.push({ id: short(id), http: rc.status, body: rc.status === 200 ? rc.json : rc.json });
}

const txRows = full.map((t) => ({
  transaction_code: t.transaction_code,
  timestamp: t.timestamp,
  amount: t.amount,
  tip_amount: t.tip_amount,
  vat_amount: t.vat_amount,
  status: t.status,
  payment_type: t.payment_type,
  entry_mode: t.entry_mode,
  user: redact(t.username ?? t.user),
  product_summary: t.product_summary,
  products: (t.products ?? []).map((p) => ({ name: p.name, quantity: p.quantity, price_with_vat: p.price_with_vat, vat_rate: p.vat_rate })),
  foreign_transaction_id: t.foreign_transaction_id ?? null,
  client_transaction_id: t.client_transaction_id ? short(t.client_transaction_id) : null,
  device: t.device_info ? { name: t.device_info.name, model: t.device_info.model, system_name: t.device_info.system_name } : null,
}));

// --- Sales API (needs a non-empty User-Agent, which api() sends) ---
const sales = await api("GET", `/v1.0/merchants/${code}/sales`, { query: { pagination_limit: Math.min(limit, 25) } });
const saleList = sales.json?.items ?? [];
const saleFull = [];
for (const s of saleList.slice(0, details)) {
  const r = await api("GET", `/v1.0/merchants/${code}/sales/${s.id}`);
  if (r.status === 200) saleFull.push(r.json);
}
const saleRows = saleFull.map((s) => ({
  id: short(s.id),
  created_at: s.created_at,
  channel: s.source?.channel,
  sub_channel: s.source?.sub_channel,
  user_id: s.user_id ?? null,
  name: s.name,
  gross: s.price?.gross_amount,
  items: (s.items ?? []).map((i) => ({
    type: i.type, name: i.name, quantity: i.quantity, unit_amount: i.price?.unit_amount,
    taxes: (i.price?.taxes ?? []).map((x) => x.percentage),
    discounts: (i.price?.discounts ?? []).length,
    sku: i.references?.sku, catalog_source: i.references?.catalog_source,
    features: (i.features ?? []).map((f) => f.name),
  })),
  payments: (s.payments ?? []).map((p) => ({ method: p.method, type: p.type, amount: p.amount, status: p.status, reference: p.reference })),
}));

const result = {
  merchant_code: code,
  transactions_history: { http: hist.status, count: histItems.length, key_paths: keyPaths(histItems), sample: redact(histItems.slice(0, 3)) },
  transactions_detail: { count: full.length, key_paths: keyPaths(full), rows: txRows },
  receipts: { key_paths: keyPaths(receipts.map((r) => r.body)), sample: redact(receipts.slice(0, 1)) },
  sales: { http: sales.status, error: sales.status === 200 ? undefined : sales.json, count: saleList.length, key_paths: keyPaths(saleFull), rows: saleRows },
};

console.log(JSON.stringify(result, null, 2));
console.error(`saved ${save("s2-transactions.json", result)}`);
