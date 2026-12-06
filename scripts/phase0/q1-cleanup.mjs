// Q1 cleanup: disable and soft-delete the TEST cash coupon created by q1-create-cash-coupon.
//
// Reads out/q1-created.json (or --id <iCoupon>). Refuses unless the coupon read back from
// the API has an alias or description starting with "TEST-". Dry-run unless --execute.
//
// Steps with --execute:
//   DELETE /v1/event/{iEvent}/coupons/{iCoupon}   for every event attached in q1 (route from the
//                                                  2026-07-07 changelog; not in public swagger)
//   POST   /v1/coupons/cash/{id}/disable          {"disabled": true, "disabledReason": "..."}
//   DELETE /v1/coupons/cash/{id}                  soft delete
//   GET    /v1/coupons/{id}                       verify disabledAt / deletedAt
//
// Usage: node --env-file=.env scripts/phase0/q1-cleanup.mjs [--id 123] [--execute]

import { api, flagValue, isExecute, pick, readJson, saveJson, show, startLog } from "./lib.mjs";

startLog("q1-cleanup");

const state = readJson("q1-created.json") ?? {};
const id = Number(flagValue("--id", state.iCoupon));
if (!id) {
  console.error("No coupon id: pass --id or run q1-create-cash-coupon --execute first.");
  process.exit(2);
}

const before = await api("GET", `/v1/coupons/${id}`);
show(`GET /v1/coupons/${id}`, before, 0);
const c = before.body ?? {};
const isTest = String(c.alias ?? "").startsWith("TEST-") || String(c.description ?? "").startsWith("TEST-");
console.log(JSON.stringify(pick(c, ["iCoupon", "alias", "description", "discountAmount", "usedCount", "usedAmount", "disabledAt", "deletedAt"])));
if (!before.ok || !isTest) {
  console.error("Refusing: coupon not found or not clearly test data (alias/description must start with TEST-).");
  process.exit(3);
}

for (const ev of state.attachedEvents ?? []) {
  const r = await api("DELETE", `/v1/event/${ev}/coupons/${id}`, undefined, { write: true });
  show(`DELETE /v1/event/${ev}/coupons/${id}`, r, 800);
}
const dis = await api("POST", `/v1/coupons/cash/${id}/disable`, { disabled: true, disabledReason: "TEST cleanup sherlocked-aftersales phase0" }, { write: true });
show(`POST /v1/coupons/cash/${id}/disable`, dis, 800);
const del = await api("DELETE", `/v1/coupons/cash/${id}`, undefined, { write: true });
show(`DELETE /v1/coupons/cash/${id}`, del, 800);

if (isExecute()) {
  const after = await api("GET", `/v1/coupons/${id}`);
  show(`GET /v1/coupons/${id} (after)`, after, 0);
  const a = after.body ?? {};
  console.log(JSON.stringify(pick(a, ["iCoupon", "disabledAt", "disabledReason", "deletedAt"])));
  saveJson("q1-cleanup.json", {
    iCoupon: id,
    disable: pick(dis, ["status", "requestId"]),
    delete: pick(del, ["status", "requestId"]),
    after: { status: after.status, disabledAt: a.disabledAt ?? null, deletedAt: a.deletedAt ?? null },
  });
}
