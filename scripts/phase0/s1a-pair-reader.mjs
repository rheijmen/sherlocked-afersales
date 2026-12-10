// s1a: PAIRS a Solo reader to the Cloud API. Changes account state. Do NOT run
// without Rik's go-ahead and a person at the reader.
//
// What it does: POST /v0.1/merchants/{code}/readers with the pairing code shown
// on a LOGGED-OUT Solo (Connections > API > Connect; code expires after 5 min).
// Docs: https://developer.sumup.com/terminal-payments/cloud-api/#pairing-solo-reader-via-cloud-api
//       https://developer.sumup.com/api/readers/create
// Note: pairing requires the Solo to be logged out of the merchant account, so
// the reader stops working as a standalone/POS-logged-in reader while paired.
// Undo: DELETE /v0.1/merchants/{code}/readers/{reader_id} (https://developer.sumup.com/api/readers/delete),
// then log in on the Solo again.
//
// Run: node scripts/phase0/s1a-pair-reader.mjs --code ABCD1234 --name "TEST-hostdesk" --execute
// Without --execute it only prints what it would send.

import { api, arg, ensureProxyEnv, merchantCode } from "./sumup-lib.mjs";
ensureProxyEnv();

const pairing = arg("code");
const name = arg("name", "TEST-phase0-solo");
if (typeof pairing !== "string" || !/^[A-Za-z0-9]{8,9}$/.test(pairing)) {
  console.error("Need --code <8 or 9 character pairing code from the Solo screen>");
  process.exit(2);
}
const code = await merchantCode();
const body = { pairing_code: pairing, name };
console.log(`POST /v0.1/merchants/${code}/readers`, JSON.stringify(body));
if (arg("execute") !== true) {
  console.log("Dry run. Add --execute to pair.");
  process.exit(0);
}
const r = await api("POST", `/v0.1/merchants/${code}/readers`, { body });
console.log(r.status, JSON.stringify(r.json, null, 2));
if (r.status === 201 || r.status === 200) console.log(`\nexport SUMUP_READER_ID=${r.json?.id}`);
