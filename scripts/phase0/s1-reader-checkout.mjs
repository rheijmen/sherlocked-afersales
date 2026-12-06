// s1: starts a EUR 1.00 card payment on a Cloud API-paired Solo reader.
// COSTS MONEY (a real card is charged EUR 1.00). Do NOT run without Rik's
// go-ahead and a person at the reader with a card. Refund afterwards with
// s1-refund.mjs and note the transaction code in docs/streams/sumup.md.
//
// Docs: https://developer.sumup.com/api/readers/create-checkout
//       https://developer.sumup.com/terminal-payments/cloud-api/#using-paired-reader
// Request: POST /v0.1/merchants/{code}/readers/{reader_id}/checkout
//   total_amount {currency EUR, minor_unit 2, value 100}, description, optional
//   affiliate {app_id, key, foreign_transaction_id, tags}, optional return_url
//   (public HTTPS webhook, event solo.transaction.updated), optional tip_rates
//   (exactly 3 fractions) and tip_timeout (30-120 s).
// Result: the response only means "accepted". The final status comes by
//   webhook (if --return-url) and is also polled here via
//   GET /v2.1/merchants/{code}/transactions?client_transaction_id=...
//
// Env (non-secret config): SUMUP_READER_ID (from s0 or s1a),
//   SUMUP_AFFILIATE_APP_ID, SUMUP_AFFILIATE_KEY (read from env, never printed).
//   The API key itself is injected by the proxy, see sumup-lib.mjs.
// Run:
//   node scripts/phase0/s1-reader-checkout.mjs                  # dry run
//   node scripts/phase0/s1-reader-checkout.mjs --execute        # EUR 1.00
//   node scripts/phase0/s1-reader-checkout.mjs --execute --tips # with tip prompt 5/10/15%
//   node scripts/phase0/s1-reader-checkout.mjs --execute --no-affiliate  # test whether the affiliate object is really required
//   add --return-url https://<your-https-endpoint> to receive the webhook

import { randomUUID } from "node:crypto";
import { api, arg, ensureProxyEnv, merchantCode, redact } from "./sumup-lib.mjs";
ensureProxyEnv();

const readerId = process.env.SUMUP_READER_ID;
if (!readerId) { console.error("Set SUMUP_READER_ID (see s0-me.mjs output)."); process.exit(2); }
const code = await merchantCode();
const foreignId = `TEST-phase0-${randomUUID()}`;

const body = {
  total_amount: { currency: "EUR", minor_unit: 2, value: 100 }, // EUR 1.00, fixed on purpose
  description: "TEST-phase0 EUR 1 Cloud API",
};
if (arg("no-affiliate") !== true) {
  const appId = process.env.SUMUP_AFFILIATE_APP_ID;
  const key = process.env.SUMUP_AFFILIATE_KEY;
  if (!appId || !key) { console.error("Set SUMUP_AFFILIATE_APP_ID and SUMUP_AFFILIATE_KEY, or pass --no-affiliate."); process.exit(2); }
  body.affiliate = { app_id: appId, key, foreign_transaction_id: foreignId, tags: { host: "TEST-host", source: "phase0" } };
}
if (arg("tips") === true) { body.tip_rates = [0.05, 0.1, 0.15]; body.tip_timeout = 30; }
const returnUrl = arg("return-url");
if (typeof returnUrl === "string") body.return_url = returnUrl;

const path = `/v0.1/merchants/${code}/readers/${readerId}/checkout`;
console.log(`POST ${path}`);
console.log(JSON.stringify(redact(body), null, 2)); // affiliate key shown as [redacted]

if (arg("execute") !== true) { console.log("Dry run. Add --execute to charge EUR 1.00."); process.exit(0); }

const st = await api("GET", `/v0.1/merchants/${code}/readers/${readerId}/status`);
console.log("reader status before:", st.status, JSON.stringify(st.json));

const r = await api("POST", path, { body });
console.log("create checkout:", r.status, JSON.stringify(r.json, null, 2));
const ctid = r.json?.data?.client_transaction_id;
if (!ctid) process.exit(1);

// Poll for up to ~3 minutes (60 s to start on the device, plus tip/PIN time).
for (let i = 0; i < 36; i++) {
  await new Promise((res) => setTimeout(res, 5000));
  const s = await api("GET", `/v0.1/merchants/${code}/readers/${readerId}/status`);
  const t = await api("GET", `/v2.1/merchants/${code}/transactions`, { query: { client_transaction_id: ctid } });
  const tx = t.status === 200 ? t.json : null;
  console.log(new Date().toISOString(), "reader:", s.json?.data?.status ?? s.json?.data?.state ?? s.status, "| tx:", t.status, tx?.status ?? "", tx?.transaction_code ?? "");
  if (tx && ["SUCCESSFUL", "FAILED", "CANCELLED"].includes(tx.status)) {
    console.log(JSON.stringify(redact({
      id: tx.id, transaction_code: tx.transaction_code, status: tx.status, amount: tx.amount, tip_amount: tx.tip_amount,
      username: tx.username, product_summary: tx.product_summary, foreign_transaction_id: tx.foreign_transaction_id,
      client_transaction_id: tx.client_transaction_id, entry_mode: tx.entry_mode, products: tx.products,
    }), null, 2));
    console.log(`\nRefund with: node scripts/phase0/s1-refund.mjs --id ${tx.id} --execute`);
    process.exit(0);
  }
}
console.log("No final status after polling. Check the reader and the SumUp dashboard; terminate with POST .../terminate if it is still waiting for a card.");
