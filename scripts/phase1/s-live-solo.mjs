// Live test of src/lib/sumup against the real Solo. Only with Rik present and his OK.
// Amount is fixed at EUR 1.00 (the module's cap). Polling only (no webhook).
// The API key is injected by the proxy; affiliate app id/key come from env.
//
//   node scripts/phase1/s-live-solo.mjs pair <CODE> --execute      -> prints reader id
//   node scripts/phase1/s-live-solo.mjs lock|unlock|lockstate --reader <id> --execute
//   node scripts/phase1/s-live-solo.mjs pay --reader <id> [--cancel-after 8] --execute
//        pay: EUR 1.00 on the Solo, polls advance() every 2 s and prints every state change.
//        --cancel-after N: host cancel N s after the card prompt (tests terminate; no charge).
//   node scripts/phase1/s-live-solo.mjs unpair --reader <id> --execute
// Build first: npx tsc -p scripts/phase1/tsconfig.sumup.json (compiles src/lib/sumup to .build/sumup).

import { createRequire } from "node:module";
import { appendFileSync, mkdirSync } from "node:fs";
import { randomUUID } from "node:crypto";

if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY !== "1") {
  const { spawnSync } = await import("node:child_process");
  const r = spawnSync(process.execPath, process.argv.slice(1), { stdio: "inherit", env: { ...process.env, NODE_USE_ENV_PROXY: "1" } });
  process.exit(r.status ?? 1);
}

const require = createRequire(import.meta.url);
const { SumUpClient, PaymentService, InMemoryPaymentStore, ReaderAdmin } = require("../../.build/sumup/index.js");

const [cmd, arg1] = process.argv.slice(2);
const flag = (n, d) => { const i = process.argv.indexOf(`--${n}`); return i < 0 ? d : process.argv[i + 1]; };
const execute = process.argv.includes("--execute");
const merchantCode = process.env.SUMUP_MERCHANT_CODE ?? "M2VRHPQ5";
const client = new SumUpClient({ merchantCode });
const admin = new ReaderAdmin(client);
const readerId = flag("reader");
mkdirSync("scripts/phase1/out", { recursive: true });
const logFile = `scripts/phase1/out/live-solo-${new Date().toISOString().slice(0, 10)}.jsonl`;
const log = (event, data = {}) => {
  const line = JSON.stringify({ t: new Date().toISOString(), event, ...data });
  console.log(line);
  appendFileSync(logFile, line + "\n");
};
if (!execute) { console.log(`Dry run of "${cmd}". Add --execute.`); process.exit(0); }

if (cmd === "pair") {
  const r = await admin.pairReader(arg1, "TEST-beurs-solo");
  log("paired", { id: r.id, status: r.status, model: r.device?.model });
} else if (cmd === "lockstate") {
  log("menu_lock_enabled", { enabled: await admin.isMenuLocked(readerId) });
} else if (cmd === "lock") {
  const pin = process.env.SUMUP_MENU_LOCK_PASSCODE;
  if (pin) await admin.lockMenu(readerId, pin);
  else await client.updateMenuLock(readerId, { enabled: true }); // uses the PIN already stored on the reader
  log("menu_locked", { enabled: await admin.isMenuLocked(readerId) });
} else if (cmd === "unlock") {
  await admin.unlockMenu(readerId);
  log("menu_unlocked", { enabled: await admin.isMenuLocked(readerId) });
} else if (cmd === "unpair") {
  log("unpaired", await admin.unpairReader(readerId));
} else if (cmd === "pay") {
  const st = await client.getReaderStatus(readerId);
  log("reader_status", { status: st.status, state: st.state, firmware: st.firmware_version, battery: st.battery_level });
  const svc = new PaymentService({
    client, store: new InMemoryPaymentStore(),
    affiliate: { appId: process.env.SUMUP_AFFILIATE_APP_ID, key: process.env.SUMUP_AFFILIATE_KEY },
    maxAmountMinor: 100,
    log: (e, d) => log(`svc.${e}`, d),
  });
  const cancelAfter = flag("cancel-after") ? Number(flag("cancel-after")) * 1000 : undefined;
  let v = await svc.startPayment({ saleId: `TEST-live-${randomUUID().slice(0, 8)}`, hostId: "TEST-host", readerId, amountMinor: 100, description: "TEST-live EUR 1" });
  log("view", v);
  let last = JSON.stringify(v), cardAt;
  const deadline = Date.now() + 5 * 60_000;
  while (["sending", "waiting", "retrying"].includes(v.status) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 2000));
    if (v.status === "waiting" && !cardAt) cardAt = Date.now();
    if (cancelAfter && cardAt && Date.now() - cardAt > cancelAfter) { log("host_cancel"); v = await svc.cancel(v.id); cardAt = Infinity; }
    else v = await svc.advance(v.id);
    const s = await client.getReaderStatus(readerId).catch(() => null);
    const now = JSON.stringify(v) + (s?.state ?? "");
    if (now !== last) { log("view", { ...v, readerState: s?.state }); last = now; }
  }
  log("final", v);
} else {
  console.error("unknown command"); process.exit(2);
}
