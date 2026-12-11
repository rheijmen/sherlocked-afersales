// DEMO PIN: ONLY ON BRANCH demo/pickup. NEVER MERGE INTO stream/app OR main.
//
// The Pickup demo preview (Rik, 2026-12-10) runs on the shared Preview environment, which injects
// real credentials. This module overwrites process.env before anything reads it: demo data, Pickup
// on, the access check off, every real switch off, and all credentials for real systems removed, so
// no real system can be reached even by mistake. It is imported first by instrumentation.ts (once per
// server instance), by the proxy, and by every module that reads credentials.

const SET: Record<string, string> = { DATA_MODE: "demo", PICKUP_ENABLED: "1", PICKUP_PAY_ENABLED: "1", DEVICE_GATE: "off" };
const OFF = ["ORDERS_ENABLED", "TEST_PAYMENT_ENABLED", "OS_SALES_LOG_ENABLED", "OS_IP_WHITELIST_ENABLED", "PICKUP_NOTE_ENABLED"];
const REMOVE_PREFIXES = ["QUINBOOK_", "SUMUP_", "L1NDA_"];
const REMOVE = ["DATABASE_URL", "DEVICE_CODES", "DEVICE_GATE_SECRET", "ALLOWED_IPS", "PICKUP_SINCE"];

export const DEMO_PIN = true;

export function applyDemoPin(env: Record<string, string | undefined> = process.env) {
  // The rest of the test suite checks the real (unpinned) code; tests/demo-pin.test.ts opts in.
  if (env.VITEST && !env.DEMO_PIN_TEST) return;
  for (const [k, v] of Object.entries(SET)) env[k] = v;
  for (const k of OFF) env[k] = "0";
  for (const k of Object.keys(env)) if (REMOVE.includes(k) || REMOVE_PREFIXES.some((p) => k.startsWith(p))) delete env[k];
}

applyDemoPin();
