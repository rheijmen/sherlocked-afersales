// Q1: can a value ("cash") coupon of EUR 150 be created by API? What was the 403?
//
// Modes (pick one; default is read-only):
//   (default)   Read-only. Lists the 5 newest cash coupons (no codes, no customer data printed)
//               so the test coupon can mirror the company's own conventions
//               (availableCount, oncePerOrder, iTaxGroup, taxFree, type, validEvents).
//               Then prints the planned POST body (dry-run).
//   --probe     Permission probe that cannot create data: POST /v1/coupons/cash WITHOUT a body.
//               ASP.NET Core runs authorization before model binding/validation, so:
//                 403 (or 401 with a valid token) -> API-User lacks ADD-CASHCOUPONS
//                 400 missing_body / validation   -> permission is fine, endpoint reachable
//                 404                             -> route not deployed on this host
//               Also POSTs to /v1/coupons/discount without a body as a control
//               (needs ADD-CASHCOUPONS OR MANAGE-CAMPAIGNS).
//   --execute   Creates exactly one cash coupon "TEST-VOUCHER-150" (EUR 150), reads it back
//               (by id, by code, usage count), optionally attaches it to events and runs the
//               coupon tester against SKUs. Writes out/q1-created.json for q1-cleanup.
//
// Options for --execute:
//   --taxgroup <id>        REQUIRED. Tax group of the 9% rooms (see q6 output: ticket pool iTaxGroup).
//                          GET /v1/coupons/find documents COUPON_MISSING_TAXGROUP for cash coupons
//                          without a tax group, so a coupon without one is not redeemable.
//   --alias <TEST-...>     Default TEST-VOUCHER-150. Must start with TEST-.
//   --count <n>            availableCount, default 1 (test coupon must not be reusable).
//   --valid-until <iso>    Default: 30 days from now (test coupon expires by itself).
//   --attach-events a,b,c  EXPERIMENTAL: POST /v1/event/{id}/coupons for each event id.
//                          Route exists (unauthenticated GET returns 401, not 404) and is in the
//                          2026-07-07 changelog, but it is NOT in the public swagger: body shape
//                          unknown. We try {"iCoupon": id} and log the answer.
//   --test-skus a,b,c      GET /v1/coupons/{id}/test?sku=... for each SKU (read-only).
//
// Usage:
//   node --env-file=.env scripts/phase0/q1-create-cash-coupon.mjs
//   node --env-file=.env scripts/phase0/q1-create-cash-coupon.mjs --probe
//   node --env-file=.env scripts/phase0/q1-create-cash-coupon.mjs --execute --taxgroup 123 \
//        --attach-events 111,222 --test-skus 333,444

import { api, assertTestName, flagValue, hasFlag, isExecute, pick, saveJson, show, startLog } from "./lib.mjs";

startLog("q1-create-cash-coupon");

const COUPON_FIELDS = [
  "iCoupon", "iCompany", "type", "description", "alias", "discountAmount", "discountPerc",
  "availableCount", "availableAmount", "totalCount", "usedCount", "usedAmount", "oncePerOrder",
  "taxFree", "iTaxGroup", "validFrom", "validThru", "iValidCustomer", "validSlotDays",
  "validSlotStart", "validSlotEnd", "visible", "disabledAt", "deletedAt", "soldPrice",
  "soldTaxRate", "fileStatus",
];
const summarizeCoupon = (c) => ({
  ...pick(c, COUPON_FIELDS),
  hasCode: Boolean(c?.code),
  hasCustomer: Boolean(c?.iCustomer),
  validEvents: (c?.validEvents ?? []).map((e) => ({ iEvent: e.iEvent, name: e.name })),
  validSkus: (c?.validStockKeepingUnits ?? []).map((s) => ({ iSku: s.iSku, name: s.name })),
});

// --- read-only: conventions of existing cash coupons ---------------------------------
const list = await api("GET", "/v1/coupons/cash?length=5&sortby=created_at&sortdir=desc", undefined, { logBody: false });
show("GET /v1/coupons/cash (5 newest)", list, 0);
if (list.ok) {
  const items = list.body?.items ?? [];
  console.log(`total in company: ${list.body?.total ?? "?"}; showing ${items.length} (codes and customers not printed)`);
  for (const c of items) console.log(JSON.stringify(summarizeCoupon(c)));
} else {
  console.log(JSON.stringify(list.body)?.slice(0, 800));
}

// --- permission probe ------------------------------------------------------------------
if (hasFlag("--probe")) {
  const cash = await api("POST", "/v1/coupons/cash", undefined, { allowWithoutExecute: true, emptyJsonBody: true });
  show("PROBE POST /v1/coupons/cash (no body)", cash, 2000);
  console.log(`  server header: ${cash.server}`);
  const disc = await api("POST", "/v1/coupons/discount", undefined, { allowWithoutExecute: true, emptyJsonBody: true });
  show("PROBE POST /v1/coupons/discount (no body, control)", disc, 2000);
  const interpret = (s) =>
    s === 403 ? "no permission (403)" : s === 401 ? "401: token rejected or permission missing" :
    s === 400 ? "permission OK, request rejected as invalid (nothing created)" :
    s === 404 ? "route not found" : `unexpected ${s}`;
  console.log(`cash: ${interpret(cash.status)} | discount: ${interpret(disc.status)}`);
  saveJson("q1-probe.json", {
    cash: pick(cash, ["status", "requestId", "server", "body"]),
    discount: pick(disc, ["status", "requestId", "server", "body"]),
  });
  process.exit(0);
}

// --- create -----------------------------------------------------------------------------
const alias = flagValue("--alias", "TEST-VOUCHER-150");
assertTestName(alias, "alias");
const taxgroup = flagValue("--taxgroup");
const validUntil = flagValue("--valid-until", new Date(Date.now() + 30 * 86400_000).toISOString().slice(0, 19));
const body = {
  description: `${alias} phase0 proof by sherlocked-aftersales; not a real voucher; disable/delete after test`,
  alias,
  discountAmount: 150,
  iTaxgroup: taxgroup ? Number(taxgroup) : undefined,
  availableCount: Number(flagValue("--count", "1")),
  oncePerOrder: true,
  validUntil,
  // Deliberately NOT set: iCustomer / iValidCustomer (voucher must not be tied to a customer),
  // validSlotDays / validSlotStart / validSlotEnd (no day restrictions).
};

if (isExecute() && !taxgroup) {
  console.error("Refusing to create: pass --taxgroup <id> (9% tax group). See q6 output.");
  process.exit(3);
}

const created = await api("POST", "/v1/coupons/cash", body, { write: true });
if (created.dryRun) {
  console.log("Dry-run only. Re-run with --execute --taxgroup <id> to create the coupon.");
  process.exit(0);
}
show("POST /v1/coupons/cash", created, 3000);
console.log(`  server header: ${created.server}`);
if (!created.ok) {
  saveJson("q1-create-failed.json", { request: body, status: created.status, requestId: created.requestId, server: created.server, body: created.body });
  process.exit(1);
}

const coupon = created.body;
const id = coupon.iCoupon;
const state = { iCoupon: id, alias, code: coupon.code, createdAt: new Date().toISOString(), attachedEvents: [] };
saveJson("q1-created.json", state);
console.log(`Created iCoupon ${id}. Cleanup: node --env-file=.env scripts/phase0/q1-cleanup.mjs --execute`);

// --- read back --------------------------------------------------------------------------
const byId = await api("GET", `/v1/coupons/${id}`);
show(`GET /v1/coupons/${id}`, byId, 0);
console.log(JSON.stringify(summarizeCoupon(byId.body), null, 2));
if (coupon.code) {
  const byCode = await api("GET", `/v1/coupons/find/${encodeURIComponent(coupon.code)}`);
  show("GET /v1/coupons/find/{code}", byCode, 0);
  console.log(`  found: ${byCode.ok}`);
}
const used = await api("GET", `/v1/coupons/${id}/used`);
show(`GET /v1/coupons/${id}/used`, used, 500);

// --- optional: restrict to events (experimental) ------------------------------------------
for (const ev of (flagValue("--attach-events", "") || "").split(",").filter(Boolean)) {
  const r = await api("POST", `/v1/event/${ev}/coupons`, { iCoupon: id }, { write: true });
  show(`POST /v1/event/${ev}/coupons {iCoupon}`, r, 1500);
  if (r.ok) state.attachedEvents.push(Number(ev));
  const l = await api("GET", `/v1/event/${ev}/coupons`, undefined, { logBody: false });
  show(`GET /v1/event/${ev}/coupons`, l, 0);
}
saveJson("q1-created.json", state);
if (state.attachedEvents.length) {
  const again = await api("GET", `/v1/coupons/${id}`);
  console.log("validEvents after attach:", JSON.stringify(summarizeCoupon(again.body).validEvents));
}

// --- optional: coupon tester against SKUs (read-only) -------------------------------------
for (const sku of (flagValue("--test-skus", "") || "").split(",").filter(Boolean)) {
  const t = await api("GET", `/v1/coupons/${id}/test?sku=${sku}`);
  console.log(`test sku ${sku}: HTTP ${t.status} valid=${t.body?.valid} reason=${t.body?.reason} source=${t.body?.skuSource} stockType=${t.body?.skuStockType}`);
}
