// Proof P7 (docs/streams/upsell.md 8.6): 15% coupon + real card payment on the Solo with TEST-ROUTE2.
// LIVE: writes to Quinbook and charges EUR 1.02. Only with Rik's OK on the day.
//   run:     node p7-card-proof.mjs run --reader <reader name> --execute
//   cleanup: node p7-card-proof.mjs cleanup --execute   (refund, cancel order, disable coupon)
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { api as qb, isExecute, OUT_DIR } from "../phase0/lib.mjs";
import { api as su, merchantCode, arg } from "../phase0/sumup-lib.mjs";

const SKU = 241687, CUSTOMER = 6736797, CENTS = 102; // TEST-ROUTE2, Rik's own test contact, fixed amount
const FILE = `${OUT_DIR}/p7-state.json`;
const st = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, "utf8")) : {};
const save = (o) => { Object.assign(st, o); fs.mkdirSync(OUT_DIR, { recursive: true }); fs.writeFileSync(FILE, JSON.stringify(st, null, 2)); };
const q = async (m, p, b, extra) => { const r = await qb(m, p, b, { logBody: false, ...extra }); console.log(`QB ${m} ${p} -> ${r.status} ${r.requestId}`); return r; };
const data = (r) => r.body?.data ?? r.body;
const die = (m, r) => { throw new Error(`${m} ${r ? JSON.stringify(r.body ?? r.json).slice(0, 500) : ""}`); };
if (!isExecute()) { console.log("Dry run: add --execute"); process.exit(0); }
const code = await merchantCode();
const mode = process.argv[2];

async function undo(reason) {
  if (st.order && !st.cancelled) { const r = await q("POST", `/v2/order/${st.order}/cancel`, { refundMethod: st.paidInQb ? "onsite" : "none", reason }); if (r.ok) save({ cancelled: true }); else console.log(JSON.stringify(r.body).slice(0, 400)); }
  else if (st.cart && !st.order) await q("DELETE", `/v2/order/cart/${st.cart}`);
  if (st.coupon && !st.disabled) { const r = await q("POST", `/v1/Coupons/${st.coupon}/disable`, { disabled: true, disabledReason: "TEST-ROUTE2 cleanup" }); if (r.ok) save({ disabled: true }); else console.log(JSON.stringify(r.body).slice(0, 400)); }
}

if (mode === "run") {
  if (st.coupon) die("State file exists; run cleanup first.");
  const readers = await su("GET", `/v0.1/merchants/${code}/readers`);
  const reader = readers.json.items.find((x) => x.name === arg("reader"));
  if (!reader) die("Reader not found");
  const s0 = await su("GET", `/v0.1/merchants/${code}/readers/${reader.id}/status`);
  console.log("reader", reader.name, JSON.stringify(s0.json?.data));
  if (s0.json?.data?.status !== "ONLINE" || (s0.json?.data?.state && s0.json.data.state !== "IDLE")) die("Reader is not online and idle; nothing started.");
  try {
    const now = Date.now(), iso = (t) => new Date(t).toISOString();
    const c = await q("POST", "/v1/Coupons/discount", { discountPercentage: 15, availableCount: 1, oncePerOrder: true, validFrom: iso(now - 60e3), validUntil: iso(now + 86400e3), alias: `TEST-ROUTE2-${now}`, description: "TEST-ROUTE2 card proof P7" });
    const iCoupon = data(c)?.iCoupon ?? data(c)?.id; if (!c.ok || !iCoupon) die("coupon", c); save({ coupon: iCoupon });
    const a = await q("POST", "/v2/order/cart/items", { iSku: SKU, quantity: 1 });
    const cart = data(a)?.iCart ?? data(a)?.cart?.iCart ?? data(a)?.cartId ?? data(a)?.id; if (!a.ok || !cart) die("cart", { body: { keys: Object.keys(data(a) ?? {}), b: a.ok ? null : a.body } }); save({ cart });
    const k = await q("POST", `/v2/order/cart/${cart}/coupons`, { iCoupon }); if (!k.ok) die("add coupon", k);
    const calc = data(await q("GET", `/v2/order/cart/${cart}/calculate`));
    console.log("calculate", JSON.stringify({ total: calc.totalPrice ?? calc.total, totalDiscount: calc.totalDiscount, couponErrors: calc.couponErrors, tax: calc.taxes ?? calc.totalTax }));
    if (Math.round((calc.totalPrice ?? calc.total) * 100) !== CENTS || (calc.couponErrors ?? []).length) die("Total is not 1.02; stopped before the Solo.", { body: calc });
    const o = await q("POST", `/v2/order/cart/${cart}/checkout`, { customer: { iCustomer: CUSTOMER }, paymentHandler: "onsite", silent: true, internalInfo: "TEST-ROUTE2 card proof P7" });
    const order = data(o)?.iOrder; if (!o.ok || !order) die("checkout", o); save({ order });
    console.log("order", order, "total", data(o).total);
    if (Math.round(data(o).total * 100) !== CENTS) die("Order total is not 1.02; stopped before the Solo.");
    const p = await su("POST", `/v0.1/merchants/${code}/readers/${reader.id}/checkout`, { body: { total_amount: { currency: "EUR", minor_unit: 2, value: CENTS }, description: `TEST-ROUTE2 order ${order}`,
      affiliate: { app_id: process.env.SUMUP_AFFILIATE_APP_ID, key: process.env.SUMUP_AFFILIATE_KEY, foreign_transaction_id: `TEST-ROUTE2-${randomUUID()}` } } });
    const ctid = p.json?.data?.client_transaction_id; console.log("solo checkout", p.status); if (!ctid) die("solo", p); save({ ctid });
    let tx; const end = Date.now() + 150e3;
    while (Date.now() < end) { await new Promise((r) => setTimeout(r, 2500));
      const t = await su("GET", `/v2.1/merchants/${code}/transactions`, { query: { client_transaction_id: ctid } });
      if (t.status === 200 && ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(t.json?.status)) { tx = t.json; break; } }
    if (!tx) { save({ unknown: true }); console.log("UNKNOWN: no final status. Check SumUp before any cleanup."); process.exit(1); }
    save({ txId: tx.id, txCode: tx.transaction_code, txStatus: tx.status, txAmount: tx.amount });
    console.log("tx", tx.status, tx.transaction_code, tx.id, tx.amount, "tip", tx.tip_amount);
    if (tx.status !== "SUCCESSFUL") die("Card payment not successful");
    const pay = await q("POST", `/v2/order/${order}/payments`, { amount: CENTS / 100, paymentHandler: "sumup", reference: tx.transaction_code });
    if (pay.ok) save({ paidInQb: true }); else console.log("PAID BUT NOT RECORDED", JSON.stringify(pay.body).slice(0, 400));
    const od = data(await q("GET", `/v2/order/${order}`));
    console.log("order read", JSON.stringify({ status: od.status, totalPrice: od.totalPrice, totalPayed: od.totalPayed, discount: od.discount ?? od.totalDiscount, items: (od.items ?? []).map((i) => ({ sku: i.iSku, q: i.quantity, unit: i.unitPrice, total: i.totalPrice, tax: i.taxRate, disc: i.discount })), payments: (od.payments ?? []).map((x) => ({ amount: x.amount, handler: x.paymentHandler, ref: x.reference })), coupons: (od.coupons ?? []).length }));
  } catch (e) { console.log("STOP:", e.message); if (st.txStatus !== "SUCCESSFUL") await undo("TEST-ROUTE2 stopped"); process.exit(1); }
}
if (mode === "cleanup") {
  if (st.unknown && !st.txId) die("Payment status unknown; check SumUp first.");
  if (st.txStatus === "SUCCESSFUL" && !st.refunded) {
    const r = await su("POST", `/v1.0/merchants/${code}/payments/${st.txId}/refunds`, { body: {} }); console.log("refund", r.status, JSON.stringify(r.json));
    if (r.status >= 300) die("refund failed; order left as is"); save({ refunded: true });
    const t = await su("GET", `/v2.1/merchants/${code}/transactions`, { query: { id: st.txId } }); console.log("tx after", t.json?.simple_status ?? t.json?.status, JSON.stringify(t.json?.events?.map((e) => [e.type, e.status, e.amount])));
  }
  await undo("TEST-ROUTE2 cleanup");
  const od = data(await q("GET", `/v2/order/${st.order}`)); console.log("order after", od.status, "payed", od.totalPayed);
  const c = await q("GET", `/v1/Coupons/${st.coupon}`); console.log("coupon after", JSON.stringify({ disabled: data(c)?.disabled ?? data(c)?.disabledAt, used: data(c)?.usedCount }));
}
