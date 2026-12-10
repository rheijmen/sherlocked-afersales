// Q3: can Quinbook mail an API-created voucher code to the guest? NOT TO RUN WITHOUT RIK'S OK.
//
// Desk research: POST /v1/coupons/cash has no mail/send flag; nothing in the docs says creation
// mails anyone. Candidate routes, in order of preference:
//   R1  Sell the voucher as an order (Q4): the order confirmation (checkout silent:false) or
//       POST /v2/order/{iOrder}/resend-confirmation mails the customer; a DIGITAL COUPON stock
//       item with generateDocument=true creates the voucher PDF on purchase. Proven only in Q4.
//   R2  POST /v1/coupons/export { exportType:"cashcoupon", exportRecipient:"customer",
//       customerId, search:<code>, outputType:"pdf"? } -> "each coupon is mailed individually to
//       its assigned contact". DANGEROUS: a loose filter mails every matching real customer.
//       This script only allows it with --customer-id of an internal test contact AND --search
//       equal to the TEST coupon code/alias.
//   R3  POST /v1/coupons/{id}/file (queue PDF), then GET /v1/coupons/{id} -> publicUrl (signed
//       PDF link). We mail that link ourselves (Resend). Mails nobody by itself.
//
// Usage (dry-run by default):
//   node --env-file=.env scripts/phase0/q3-mail-route.mjs --coupon <iCoupon> --route pdf
//   node ... --coupon <iCoupon> --route export --customer-id <internal contact> --search TEST-VOUCHER-150
//   node ... --route resend --order <iOrder>     (order must be a TEST order to an internal address)
//   add --riks-ok --execute to actually call.

import { api, assertTestName, flagValue, isExecute, requireRiksOk, show, startLog } from "./lib.mjs";

startLog("q3-mail-route");
const ok = requireRiksOk("Q3 (mail route)");
if (!ok && isExecute()) process.exit(4);
const route = flagValue("--route", "pdf");
const iCoupon = Number(flagValue("--coupon"));

if (route === "pdf") {
  const r = await api("POST", `/v1/coupons/${iCoupon}/file`, undefined, { write: true });
  show(`POST /v1/coupons/${iCoupon}/file`, r, 1000);
  if (isExecute()) {
    await new Promise((res) => setTimeout(res, 5000));
    const c = await api("GET", `/v1/coupons/${iCoupon}`);
    console.log(JSON.stringify({ fileStatus: c.body?.fileStatus, fileGenerated: c.body?.fileGenerated, hasPdfUrl: Boolean(c.body?.pdfUrl), hasPublicUrl: Boolean(c.body?.publicUrl), fileErrorCode: c.body?.fileErrorCode }));
  }
} else if (route === "export") {
  const customerId = flagValue("--customer-id");
  const search = flagValue("--search");
  assertTestName(search, "--search");
  if (!customerId) {
    console.error("--customer-id of an internal test contact is required (never a guest).");
    process.exit(2);
  }
  const r = await api("POST", "/v1/coupons/export", { exportType: "cashcoupon", exportRecipient: "customer", customerId: String(customerId), search, filterState: "valid", outputType: "pdf" }, { write: true });
  show("POST /v1/coupons/export", r, 1000);
} else if (route === "resend") {
  const iOrder = flagValue("--order");
  const r = await api("POST", `/v2/order/${iOrder}/resend-confirmation`, undefined, { write: true });
  show(`POST /v2/order/${iOrder}/resend-confirmation`, r, 1000);
}
