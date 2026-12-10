// Q4: can a voucher be sold as an order (credit 150, price 127.50, 9% VAT on the amount paid)
// with a SumUp payment recorded? NOT TO RUN WITHOUT RIK'S EXPLICIT OK.
//
// Why it needs an OK: checkout creates a live order AND an invoice in Quinbook's bookkeeping.
// Invoices cannot be deleted; cancelling leaves a credit note. Use a EUR 1 SumUp test payment
// (sumup stream) and an internal email address.
//
// Desk research basis:
//   - StockItemDto: type DIGITAL + digitalType COUPON = voucher item; digitalValue (credit) and
//     price (what the guest pays) are separate fields; VARIABLE + digitalMin/Max/FreeInput = free
//     amount; taxrate / iTaxgroup per item; generateDocument = voucher PDF on purchase.
//   - CouponDto.soldPrice / soldPriceNet / soldTaxRate: "value 160 sold for 140 -> 140",
//     filled for vouchers that were sold (GET /v1/coupons/cash), null for manual ones.
//   - OrderV2ResponseDto.issuedCoupons: coupons issued on an order.
//   - POST /v2/order/{iOrder}/payments: offline handlers only (onsite, transfer, pos_*),
//     e.g. pos_card with reference = SumUp transaction code.
//
// Steps (dry-run by default):
//   POST /v2/order/cart/items          { iSku: <voucher item sku>, quantity: 1 [, attributes / manualAdjustment] }
//   GET  /v2/order/cart/{id}/calculate -> expect total 127.50, taxRate 9, taxAmount 10.53
//   POST /v2/order/cart/{id}/checkout  { customer:{internal email}, silent:true, internalInfo:"TEST-PHASE0 ..." }
//   POST /v2/order/{iOrder}/payments   { amount, paymentHandler:"pos_card", reference:"TEST-SUMUP-<tx>" }
//   GET  /v2/order/{iOrder}            -> items, taxes, payments, issuedCoupons
//   GET  /v1/coupons/{issued}          -> discountAmount (credit) vs soldPrice/soldTaxRate
//
// Usage:
//   node --env-file=.env scripts/phase0/q4-sell-voucher-order.mjs --sku <voucher sku> \
//        --customer-email <internal address> --amount 127.50 --reference TEST-SUMUP-<tx>
//   add --riks-ok --execute to actually call.

import { api, flagValue, isExecute, requireRiksOk, show, startLog } from "./lib.mjs";

startLog("q4-sell-voucher-order");
const ok = requireRiksOk("Q4 (live order + invoice)");
if (!ok && isExecute()) process.exit(4);

const iSku = Number(flagValue("--sku"));
const email = flagValue("--customer-email");
const amount = Number(flagValue("--amount", "127.50"));
const reference = flagValue("--reference", "TEST-SUMUP-<tx>");
if (!iSku || !email) {
  console.error("Need --sku <voucher item sku> and --customer-email <internal address>.");
  process.exit(2);
}
const item = { iSku, quantity: 1 };
const adj = flagValue("--manual-adjustment");
if (adj) Object.assign(item, { manualAdjustment: Number(adj), manualAdjustmentNotice: "TEST-PHASE0 85% price" });

const cart = await api("POST", "/v2/order/cart/items", item, { write: true });
show("POST /v2/order/cart/items", cart, 1500);
const iCart = cart.body?.iCart ?? "<iCart>";
if (isExecute()) show("calculate", await api("GET", `/v2/order/cart/${iCart}/calculate`), 4000);
else console.log(`[dry-run] GET /v2/order/cart/${iCart}/calculate`);

const co = await api(
  "POST",
  `/v2/order/cart/${iCart}/checkout`,
  { customer: { emailAddress: email, firstName: "TEST", lastName: "TEST-PHASE0", language: "en" }, silent: true, paymentHandler: "pos_card", internalInfo: "TEST-PHASE0 Q4 voucher sale test" },
  { write: true },
);
show("POST checkout", co, 2000);
const iOrder = co.body?.iOrder ?? "<iOrder>";
const pay = await api("POST", `/v2/order/${iOrder}/payments`, { amount, paymentHandler: "pos_card", reference }, { write: true });
show(`POST /v2/order/${iOrder}/payments`, pay, 2000);
if (isExecute()) {
  const order = await api("GET", `/v2/order/${iOrder}`);
  show(`GET /v2/order/${iOrder}`, order, 6000);
  for (const c of order.body?.issuedCoupons ?? []) {
    const cc = await api("GET", `/v1/coupons/${c.iCoupon}`);
    console.log("issued coupon:", JSON.stringify({ iCoupon: c.iCoupon, discountAmount: cc.body?.discountAmount, soldPrice: cc.body?.soldPrice, soldTaxRate: cc.body?.soldTaxRate, iTaxGroup: cc.body?.iTaxGroup, taxFree: cc.body?.taxFree }));
  }
}
