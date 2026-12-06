// s1-refund: fully refunds ONE test transaction of exactly EUR 1.00.
// Irreversible. Run only for the EUR 1 test payments made with
// s1-reader-checkout.mjs (or a EUR 1 test sale Rik made in the POS), with
// Rik's go-ahead. Note the transaction code in docs/streams/sumup.md.
//
// Docs: https://developer.sumup.com/api/transactions/refund
// Request: POST /v1.0/merchants/{code}/payments/{transaction_id}/refunds
//   empty body = full refund. Takes the transaction ID (UUID), not the code.
//
// Run: node scripts/phase0/s1-refund.mjs --id <transaction id>             # dry run
//      node scripts/phase0/s1-refund.mjs --code <transaction code>         # looks up the id
//      node scripts/phase0/s1-refund.mjs --id <transaction id> --execute

import { api, arg, ensureProxyEnv, merchantCode } from "./sumup-lib.mjs";
ensureProxyEnv();

const code = await merchantCode();
const id = arg("id");
const txCode = arg("code");
if (typeof id !== "string" && typeof txCode !== "string") { console.error("Need --id <transaction id> or --code <transaction code>"); process.exit(2); }

const q = typeof id === "string" ? { id } : { transaction_code: txCode };
const t = await api("GET", `/v2.1/merchants/${code}/transactions`, { query: q });
if (t.status !== 200) { console.error("lookup failed", t.status, JSON.stringify(t.json)); process.exit(1); }
const tx = t.json;
console.log({ id: tx.id, transaction_code: tx.transaction_code, amount: tx.amount, currency: tx.currency, status: tx.status, simple_status: tx.simple_status, timestamp: tx.timestamp });

// Safety guard: only EUR 1.00 test payments, nothing else.
if (!(tx.currency === "EUR" && Number(tx.amount) === 1 && tx.status === "SUCCESSFUL")) {
  console.error("Refusing: this script only refunds a SUCCESSFUL EUR 1.00 transaction.");
  process.exit(3);
}
if (arg("execute") !== true) { console.log("Dry run. Add --execute to refund EUR 1.00."); process.exit(0); }

const r = await api("POST", `/v1.0/merchants/${code}/payments/${tx.id}/refunds`, { body: {} });
console.log("refund:", r.status, JSON.stringify(r.json));
const after = await api("GET", `/v2.1/merchants/${code}/transactions`, { query: { id: tx.id } });
console.log("after:", { status: after.json?.status, simple_status: after.json?.simple_status, refunded: (after.json?.events ?? []).filter((e) => e.type === "REFUND") });
