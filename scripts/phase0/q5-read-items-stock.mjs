// Q5: do Quinbook items carry stock, variants and locations, readable/writable by API? Read-only.
//
// Documented (public swagger): GET /v1/stock/{language} -> { items: StockItemDto[], categories }.
// StockItemDto has totalStock/minStock/hasStock (stock), iStockItemGroup/groupName/groupLabel
// (variants = "article group" sub-items, each its own item with own price and stock),
// type PHYSICAL|DIGITAL, digitalType COUPON|ESPOTO|TABGAME|GAME|GENERIC|VARIABLE, digitalValue,
// price, taxrate, iTaxgroup, visibleOffline (POS), generateDocument (voucher PDF on purchase).
// No location field exists in StockItemDto.
//
// Also probes routes from the changelog that are NOT in the public swagger (status only):
//   GET /v1/stock/skus, GET /v1/stock/movements, GET /v1/stock/items/{id}
//
// No write endpoint for stock quantity exists in the public swagger; this script does not write.
//
// Usage: node --env-file=.env scripts/phase0/q5-read-items-stock.mjs

import { api, saveJson, show, startLog } from "./lib.mjs";

startLog("q5-read-items-stock");

const stock = await api("GET", "/v1/stock/en", undefined, { logBody: false });
show("GET /v1/stock/en", stock, 0);
if (!stock.ok) {
  console.log(JSON.stringify(stock.body)?.slice(0, 1000));
  process.exit(1);
}
const items = stock.body?.items ?? [];
const categories = stock.body?.categories ?? [];
const rows = items.map((i) => ({
  iStockItem: i.iStockItem,
  iSku: i.iSku,
  name: i.name,
  type: i.type,
  digitalType: i.digitalType,
  digitalValue: i.digitalValue,
  digitalMin: i.digitalMin,
  digitalMax: i.digitalMax,
  digitalFreeInput: i.digitalFreeInput,
  digitalExpire: i.digitalExpire,
  price: i.price,
  taxrate: i.taxrate,
  iTaxgroup: i.iTaxgroup,
  totalStock: i.totalStock,
  minStock: i.minStock,
  group: i.groupName ? `${i.groupName} / ${i.groupLabel ?? i.name}` : null,
  visibleOnline: i.visibleOnline,
  visibleOffline: i.visibleOffline,
  standaloneOrderable: i.standaloneOrderable,
  generateDocument: i.generateDocument,
  externalReference: i.externalReference,
  categoryName: i.categoryName,
  deletedAt: i.deletedAt,
}));
console.log(`items: ${items.length}, categories: ${categories.length}`);
console.table(rows.map((r) => ({ id: r.iStockItem, sku: r.iSku, name: r.name, type: r.type, dig: r.digitalType, value: r.digitalValue, price: r.price, vat: r.taxrate, stock: r.totalStock, group: r.group, pos: r.visibleOffline })));
const voucherItems = rows.filter((r) => r.type === "DIGITAL");
console.log("Digital items (voucher candidates for Q4):", JSON.stringify(voucherItems, null, 2));
const keys = new Set(items.flatMap((i) => Object.keys(i)));
console.log("Fields present on items:", [...keys].sort().join(", "));
console.log("Location-like fields:", [...keys].filter((k) => /locat|store|warehouse|branch/i.test(k)).join(", ") || "none");

const probes = {};
for (const p of ["/v1/stock/skus", "/v1/stock/movements?length=1", items[0] ? `/v1/stock/items/${items[0].iStockItem}` : null].filter(Boolean)) {
  const r = await api("GET", p, undefined, { logBody: false });
  const topKeys = r.body && typeof r.body === "object" ? Object.keys(Array.isArray(r.body) ? r.body[0] ?? {} : r.body).slice(0, 40) : null;
  console.log(`probe GET ${p}: HTTP ${r.status}, x-request-id ${r.requestId}, keys ${JSON.stringify(topKeys)}`);
  probes[p] = { status: r.status, requestId: r.requestId, topKeys };
}

saveJson("q5-stock.json", { requestId: stock.requestId, items: rows, categories: categories.map((c) => ({ id: c.iStockCategory, name: c.name, visibleOffline: c.visibleOffline })), fields: [...keys].sort(), probes });
