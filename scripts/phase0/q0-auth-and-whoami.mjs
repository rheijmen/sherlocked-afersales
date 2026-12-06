// Q0: who am I? Read-only.
//
// 1. POST /v1/auth/token (client_credentials). Prints a masked token summary and the
//    JWT claims (payload only, never the signature).
// 2. GET /v1/me?compact=true  -> active company + companies this identity can switch to.
// 3. GET /v1/me               -> full payload; we print only permission/role-like keys,
//    because they settle what the earlier 403 on cash coupons was (ADD-CASHCOUPONS?).
// 4. Read-only permission probes on list endpoints (no data created):
//      GET /v1/coupons/cash?length=1        needs LIST-CASHCOUPONS
//      GET /v1/coupons/discount?length=1    needs LIST-CASHCOUPONS or MANAGE-CAMPAIGNS
//      GET /v1/stock/en                     needs LIST-STOCK or ADD-BOOKINGS or EDIT-BOOKINGS
//      GET /v2/order?limit=1                needs LIST-BOOKINGS
//      GET /v1/sales/invoices?limit=1       needs 32-SETTINGS (accounting)
//    Required permissions come from GET /v1/doc/structure (requiredPermissions).
//
// Usage: node --env-file=.env scripts/phase0/q0-auth-and-whoami.mjs

import { api, getToken, jwtClaims, show, startLog, tokenSummary, saveJson } from "./lib.mjs";

startLog("q0-auth-and-whoami");

const tok = await getToken();
console.log("Token:", JSON.stringify(tokenSummary(tok), null, 2));
const claims = jwtClaims(tok.access_token);
console.log("JWT claims (payload only):", JSON.stringify(claims, null, 2));

const meCompact = await api("GET", "/v1/me?compact=true");
show("GET /v1/me?compact=true", meCompact, 4000);

const meFull = await api("GET", "/v1/me", undefined, { logBody: false });
show("GET /v1/me", meFull, 0);

// Walk the full /v1/me payload and collect anything that looks like a permission.
const found = [];
function walk(node, trail) {
  if (Array.isArray(node)) return node.forEach((v, i) => walk(v, `${trail}[${i}]`));
  if (!node || typeof node !== "object") return;
  for (const [k, v] of Object.entries(node)) {
    const p = `${trail}.${k}`;
    if (/perm|right|role|scope|module|feature/i.test(k)) found.push({ path: p, value: v });
    walk(v, p);
  }
}
walk(meFull.body, "me");
const flat = JSON.stringify(found);
console.log("Permission-like keys in /v1/me:", flat.length > 6000 ? flat.slice(0, 6000) + "..." : flat);
for (const perm of ["ADD-CASHCOUPONS", "LIST-CASHCOUPONS", "MANAGE-CAMPAIGNS", "ADD-BOOKINGS", "EDIT-BOOKINGS", "LIST-STOCK", "LIST-EVENTS"]) {
  const inMe = JSON.stringify(meFull.body ?? "").includes(perm);
  console.log(`  ${perm}: ${inMe ? "mentioned in /v1/me" : "not mentioned in /v1/me (may use another encoding)"}`);
}

const probes = [
  ["/v1/coupons/cash?length=1", "LIST-CASHCOUPONS"],
  ["/v1/coupons/discount?length=1", "LIST-CASHCOUPONS or MANAGE-CAMPAIGNS"],
  ["/v1/stock/en", "LIST-STOCK or ADD-BOOKINGS or EDIT-BOOKINGS"],
  ["/v2/order?limit=1", "LIST-BOOKINGS"],
  ["/v1/sales/invoices?limit=1", "32-SETTINGS"],
];
const probeResults = [];
for (const [p, perm] of probes) {
  const r = await api("GET", p, undefined, { logBody: false });
  console.log(`probe GET ${p} (needs ${perm}): HTTP ${r.status}, x-request-id ${r.requestId}`);
  probeResults.push({ path: p, needs: perm, status: r.status, requestId: r.requestId });
}

saveJson("q0-summary.json", {
  token: tokenSummary(tok),
  claims,
  meCompact: { status: meCompact.status, requestId: meCompact.requestId, body: meCompact.body },
  meFullStatus: meFull.status,
  permissionLike: found,
  probes: probeResults,
});
