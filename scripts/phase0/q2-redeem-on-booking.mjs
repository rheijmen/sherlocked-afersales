// Q2: how does the TEST cash coupon behave when redeemed? NOT TO RUN WITHOUT RIK'S EXPLICIT OK.
//
// Why it needs an OK: adding a slot item to a cart can hold a real room slot while the cart is
// open, and --checkout creates a live booking (order + invoice) that redeems the coupon.
//
// Steps (dry-run by default; every write also needs --riks-ok --execute):
//   A. calculate only (no order):
//      POST /v2/order/cart/items      { iSku, quantity, slotStart, slotEnd, iEvent, iEventSlot }
//      POST /v2/order/cart/{id}/coupons { iCoupon }
//      GET  /v2/order/cart/{id}/calculate   -> subtotal, totalDiscount, total, couponErrors
//      DELETE /v2/order/cart/{id}            (release the cart)
//      Run this for (1) a Beurs room or Brain Fog slot, (2) a room the coupon must NOT work on,
//      (3) a merch item (no slot, --merch-sku). Answers "does it work where it must not".
//   B. --checkout (only with an extra OK): checkout silent:true to an internal test contact,
//      then GET /v1/coupons/{id} to read usedAmount / availableAmount / availableCount
//      ("what remains after EUR 150 on a EUR 159 booking, or EUR 200 on EUR 159"),
//      then cancel the order (POST /v2/order/{id}/cancel) and read the coupon again.
//
// Also read-only and safe at any time: GET /v1/coupons/{id}/test?sku=...&slotstart=...
// (q1 --test-skus). Note: the documented tester reason keys contain no event/SKU restriction
// key, so the tester alone may not prove the room restriction; step A does.
//
// Usage:
//   node --env-file=.env scripts/phase0/q2-redeem-on-booking.mjs --coupon <iCoupon> \
//        --sku <iSku> --event <iEvent> --event-slot <iEventSlot> \
//        --slot-start 2027-01-20T10:00:00 --slot-end 2027-01-20T11:00:00 [--quantity 2]
//   node ... --coupon <iCoupon> --merch-sku <iSku>
//   add --riks-ok --execute to actually call; add --checkout --customer-email <internal> for B.

import { api, flagValue, hasFlag, isExecute, requireRiksOk, show, startLog } from "./lib.mjs";

startLog("q2-redeem-on-booking");
const ok = requireRiksOk("Q2 (redeem coupon on a booking)");
if (!ok && isExecute()) process.exit(4);

const iCoupon = Number(flagValue("--coupon"));
const merchSku = flagValue("--merch-sku");
const item = merchSku
  ? { iSku: Number(merchSku), quantity: 1 }
  : {
      iSku: Number(flagValue("--sku")),
      quantity: Number(flagValue("--quantity", "2")),
      iEvent: Number(flagValue("--event")),
      iEventSlot: Number(flagValue("--event-slot")),
      slotStart: flagValue("--slot-start"),
      slotEnd: flagValue("--slot-end"),
    };
if (!iCoupon || !item.iSku) {
  console.error("Need --coupon and --sku (with slot args) or --merch-sku.");
  process.exit(2);
}

const cart = await api("POST", "/v2/order/cart/items", item, { write: true });
show("POST /v2/order/cart/items", cart, 1500);
const iCart = cart.body?.iCart ?? "<iCart>";
const add = await api("POST", `/v2/order/cart/${iCart}/coupons`, { iCoupon }, { write: true });
show(`POST /v2/order/cart/${iCart}/coupons`, add, 1500);
const calc = isExecute() ? await api("GET", `/v2/order/cart/${iCart}/calculate`) : { dryRun: true, status: 0 };
if (calc.dryRun) console.log(`[dry-run] GET /v2/order/cart/${iCart}/calculate`);
else show(`GET /v2/order/cart/${iCart}/calculate`, calc, 4000);

if (hasFlag("--checkout")) {
  const email = flagValue("--customer-email");
  if (!email) {
    console.error("--checkout needs --customer-email <internal Sherlocked address> (never a guest).");
    process.exit(2);
  }
  const co = await api(
    "POST",
    `/v2/order/cart/${iCart}/checkout`,
    { customer: { emailAddress: email, firstName: "TEST", lastName: "TEST-PHASE0", language: "en" }, silent: true, internalInfo: "TEST-PHASE0 Q2 coupon redemption test, cancel after test" },
    { write: true },
  );
  show("POST checkout", co, 2000);
  const after = isExecute() ? await api("GET", `/v1/coupons/${iCoupon}`) : null;
  if (after) console.log("coupon after redeem:", JSON.stringify({ usedAmount: after.body?.usedAmount, availableAmount: after.body?.availableAmount, availableCount: after.body?.availableCount, usedCount: after.body?.usedCount }));
  console.log("Cancel afterwards: POST /v2/order/{iOrder}/cancel {reason:'TEST-PHASE0 cleanup'} and re-read the coupon.");
} else {
  const del = await api("DELETE", `/v2/order/cart/${iCart}`, undefined, { write: true });
  show(`DELETE /v2/order/cart/${iCart}`, del, 800);
}
