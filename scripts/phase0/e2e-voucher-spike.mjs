// e2e spike: sell TEST-VOUCHER end to end, the way the host app will.
//   1. read the voucher item from Quinbook (price, credit, VAT group)
//   2. charge its price on the paired SumUp Solo (Cloud API), poll the result
//   3. only on SUCCESSFUL: Quinbook cart -> checkout on the test contact -> payment
//      with paymentHandler "sumup" and reference = SumUp transaction code
//   4. read the order back until issuedCoupons appears (Quinbook mails the voucher)
// Cleanup is a separate step (`cleanup`), so the mail and PDF can be checked first.
//
// COSTS MONEY (a real card is charged, max EUR 1.00) and creates a live Quinbook
// order + invoice. Run only with Rik present and his OK: --riks-ok --execute.
// Guards: item name must start with TEST-, amount <= EUR 1.00, customer is the
// Newground TEST contact unless --customer is given.
//
// Env: QUINBOOK_CLIENT_ID/SECRET (lib.mjs), SUMUP_READER_ID, SUMUP_AFFILIATE_APP_ID,
//   SUMUP_AFFILIATE_KEY. The SumUp API key is injected by the proxy (sumup-lib.mjs).
//
// Run (from the repo root, NODE_USE_ENV_PROXY=1):
//   node scripts/phase0/e2e-voucher-spike.mjs sell                          # dry run
//   node scripts/phase0/e2e-voucher-spike.mjs sell --riks-ok --execute
//   node scripts/phase0/e2e-voucher-spike.mjs cleanup --order <iOrder> --tx <sumup tx id> --riks-ok --execute
//     cleanup = SumUp refund, Quinbook payment refund, follow successorOrder, cancel it.

import { randomUUID } from "node:crypto";
import { api as qb, flagValue, hasFlag, isExecute, requireRiksOk, saveJson, show, startLog } from "./lib.mjs";
import { api as su, merchantCode, redact } from "./sumup-lib.mjs";

// No default: TEST-VOUCHER (238525) was deleted in Quinbook on 2026-12-16; pass --sku of a current test item.
const SKU = Number(flagValue("--sku", ""));
if (!Number.isInteger(SKU) || SKU <= 0) throw new Error("--sku <iSku of a TEST- item> is required");
const CUSTOMER = Number(flagValue("--customer", "6736797")); // Newground TEST
const MAX_EUR = 1.0;
const cmd = process.argv[2];
startLog(`e2e-voucher-spike-${cmd}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const live = () => isExecute() && hasFlag("--riks-ok");

if (cmd === "sell") await sell();
else if (cmd === "cleanup") await cleanup();
else { console.error("Usage: e2e-voucher-spike.mjs sell|cleanup [...]"); process.exit(2); }

async function sell() {
  if (!requireRiksOk("e2e spike (card charge + live order)") && isExecute()) process.exit(4);

  // 1. item
  const st = await qb("GET", "/v1/stock/en");
  const items = st.body?.items ?? st.body?.data ?? st.body ?? [];
  const list = Array.isArray(items) ? items : Object.values(items);
  const item = list.find((i) => (i.skus ?? []).some((s) => Number(s.iSku ?? s.id) === SKU) || Number(i.iSku) === SKU);
  const name = item?.name ?? item?.title ?? "";
  const sku = (item?.skus ?? []).find((s) => Number(s.iSku ?? s.id) === SKU) ?? item ?? {};
  const price = Number(sku.price ?? item?.price);
  console.log("item:", JSON.stringify({ name, iSku: SKU, price, digitalValue: item?.digitalValue ?? sku.digitalValue, iTaxgroup: item?.iTaxgroup, categoryIds: item?.categoryIds }));
  if (!name.startsWith("TEST-")) { console.error(`Refusing: item ${SKU} is "${name}", not a TEST- item.`); process.exit(3); }
  if (!(price > 0 && price <= MAX_EUR)) { console.error(`Refusing: price ${price} is not between 0 and EUR ${MAX_EUR}.`); process.exit(3); }

  // 2. charge on the Solo
  const readerId = process.env.SUMUP_READER_ID;
  const appId = process.env.SUMUP_AFFILIATE_APP_ID;
  const key = process.env.SUMUP_AFFILIATE_KEY;
  if (!readerId || !appId || !key) { console.error("Set SUMUP_READER_ID, SUMUP_AFFILIATE_APP_ID, SUMUP_AFFILIATE_KEY."); process.exit(2); }
  const code = await merchantCode();
  const foreignId = `TEST-e2e-${randomUUID()}`;
  const body = {
    total_amount: { currency: "EUR", minor_unit: 2, value: Math.round(price * 100) },
    description: `TEST-e2e ${name}`,
    affiliate: { app_id: appId, key, foreign_transaction_id: foreignId, tags: { host: "TEST-host", source: "e2e-spike" } },
  };
  const path = `/v0.1/merchants/${code}/readers/${readerId}/checkout`;
  console.log(`POST ${path}\n${JSON.stringify(redact(body), null, 2)}`);
  console.log(`Then Quinbook: cart {iSku:${SKU}} -> checkout {iCustomer:${CUSTOMER}, paymentHandler:"onsite"} -> payments {amount:${price}, paymentHandler:"sumup", reference:<tx code>}`);
  if (!live()) { console.log("Dry run. Add --riks-ok --execute."); return; }

  const r = await su("POST", path, { body });
  console.log("solo checkout:", r.status, JSON.stringify(r.json));
  const ctid = r.json?.data?.client_transaction_id;
  if (!ctid) process.exit(1);
  let tx = null;
  for (let i = 0; i < 36 && !tx; i++) {
    await sleep(5000);
    const t = await su("GET", `/v2.1/merchants/${code}/transactions`, { query: { client_transaction_id: ctid } });
    const s = t.status === 200 ? t.json : null;
    console.log(new Date().toISOString(), "tx:", t.status, s?.status ?? "", s?.transaction_code ?? "");
    if (s && ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(s.status)) tx = s;
  }
  if (!tx) { console.log("No final status. Terminate on the reader; nothing booked in Quinbook."); process.exit(1); }
  const txInfo = { id: tx.id, transaction_code: tx.transaction_code, status: tx.status, amount: tx.amount, foreign_transaction_id: tx.foreign_transaction_id };
  console.log("sumup:", JSON.stringify(txInfo));
  if (tx.status !== "SUCCESSFUL") { console.log("Payment not successful: nothing booked in Quinbook (this is the intended app behaviour)."); return; }

  // 3. Quinbook order
  const add = await qb("POST", "/v2/order/cart/items", { iSku: SKU, quantity: 1 }, { write: true });
  show("cart add", add, 600);
  const iCart = add.body?.iCart;
  if (!iCart) { console.error(`NO CART. SumUp tx ${tx.id} is charged: refund it with s1-refund.mjs.`); process.exit(1); }
  show("calculate", await qb("GET", `/v2/order/cart/${iCart}/calculate`), 800);
  const co = await qb("POST", `/v2/order/cart/${iCart}/checkout`, {
    customer: { iCustomer: CUSTOMER }, paymentHandler: "onsite", silent: false,
    internalInfo: `TEST-E2E host=TEST-host sumup=${tx.transaction_code} foreign=${foreignId}`,
  }, { write: true });
  console.log(`checkout: HTTP ${co.status}, x-request-id ${co.requestId}`);
  const iOrder = co.body?.iOrder;
  if (!iOrder) { console.error(JSON.stringify(co.body), `\nNO ORDER. Refund SumUp tx ${tx.id}.`); process.exit(1); }
  const pay = await qb("POST", `/v2/order/${iOrder}/payments`, { amount: price, paymentHandler: "sumup", reference: tx.transaction_code }, { write: true });
  show("payment (sumup)", pay, 1200);

  // 4. read back until the voucher is issued
  let o;
  for (let i = 0; i < 10; i++) {
    await sleep(3000);
    o = await qb("GET", `/v2/order/${iOrder}`);
    if ((o.body?.issuedCoupons ?? []).length) break;
  }
  const b = o.body ?? {};
  const summary = {
    sumup: txInfo, iOrder, orderNumber: b.orderNumber, total: b.total, totalPayed: b.totalPayed, totalTax: b.totalTax,
    payments: (b.payments ?? []).map((p) => ({ iPayment: p.iPayment ?? p.id, amount: p.amount, paymentHandler: p.paymentHandler, reference: p.reference })),
    issuedCoupons: (b.issuedCoupons ?? []).map((c) => ({ iCoupon: c.iCoupon, amount: c.amount })),
  };
  console.log(JSON.stringify(summary, null, 2));
  saveJson(`e2e-sell-${iOrder}.json`, summary);
  console.log(`\nCheck the mail + PDF, then:\nnode scripts/phase0/e2e-voucher-spike.mjs cleanup --order ${iOrder} --tx ${tx.id} --riks-ok --execute`);
}

async function cleanup() {
  if (!requireRiksOk("e2e cleanup (refunds + cancel)") && isExecute()) process.exit(4);
  const iOrder = Number(flagValue("--order"));
  const txId = flagValue("--tx");
  if (!iOrder || !txId) { console.error("Need --order <iOrder> --tx <sumup transaction id>."); process.exit(2); }

  // SumUp refund (guarded: SUCCESSFUL, EUR, <= 1.00)
  const code = await merchantCode();
  const t = await su("GET", `/v2.1/merchants/${code}/transactions`, { query: { id: txId } });
  const tx = t.json ?? {};
  console.log("sumup tx:", JSON.stringify({ id: tx.id, transaction_code: tx.transaction_code, amount: tx.amount, status: tx.status }));
  const refundable = tx.currency === "EUR" && Number(tx.amount) <= MAX_EUR && tx.status === "SUCCESSFUL";
  // Quinbook order + payment
  const o = await qb("GET", `/v2/order/${iOrder}`);
  const pay = (o.body?.payments ?? []).find((p) => (p.handler ?? p.paymentHandler) === "sumup" && Number(p.amount) > 0);
  const iPayment = pay?.iOrderPayment ?? pay?.iPayment ?? pay?.id;
  console.log("quinbook order:", o.status, JSON.stringify({ internalInfo: o.body?.internalInfo, totalPayed: o.body?.totalPayed, iPayment }));
  if (!String(o.body?.internalInfo ?? "").startsWith("TEST-")) { console.error("Refusing: order is not a TEST- order."); process.exit(3); }
  if (!live()) { console.log(`Dry run: refund SumUp ${txId}${refundable ? "" : " (NOT refundable, skipped)"}, refund QB payment ${iPayment}, cancel successor. Add --riks-ok --execute.`); return; }

  if (refundable) {
    const r = await su("POST", `/v1.0/merchants/${code}/payments/${tx.id}/refunds`, { body: {} });
    console.log("sumup refund:", r.status, JSON.stringify(r.json));
  } else console.log("SumUp refund skipped (status/amount guard).");

  let target = iOrder;
  if (iPayment) {
    const rf = await qb("POST", `/v2/order/${iOrder}/payments/${iPayment}/refund`, undefined, { write: true, emptyJsonBody: true });
    show("quinbook payment refund", rf, 800);
    target = rf.body?.successorOrder?.iOrder ?? rf.body?.iOrder ?? target;
  }
  // A refund creates a successor order; the old one answers 409 V2_ORDER_CHANGED with successorOrder.
  const chk = await qb("GET", `/v2/order/${target}`);
  target = chk.body?.successorOrder?.iOrder ?? chk.body?.errors?.[0]?.successorOrder?.iOrder ?? target;
  const cx = await qb("POST", `/v2/order/${target}/cancel`, { reason: "TEST-E2E cleanup" }, { write: true });
  show(`cancel ${target}`, cx, 800);
  const after = await qb("GET", `/v2/order/${target}`);
  console.log("after:", JSON.stringify({ iOrder: target, cancelled: after.body?.cancelled, totalPayed: after.body?.totalPayed, issuedCoupons: after.body?.issuedCoupons?.map((c) => ({ iCoupon: c.iCoupon, amount: c.amount })) }));
  console.log("\nUnpair the reader afterwards if the test is done (DELETE reader, Solo: Connections > API > Disconnect).");
}
