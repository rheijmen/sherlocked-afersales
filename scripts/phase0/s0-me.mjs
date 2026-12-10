// s0: read-only. Confirms API access, finds the merchant code, lists paired
// Cloud API readers and their status. Writes a redacted summary to out/s0-me.json.
//
// Run: node scripts/phase0/s0-me.mjs
// Endpoints (all GET, read-only):
//   /v0.1/me                                   (used in SumUp's API key docs example; not in openapi.json)
//   /v0.1/memberships                          https://developer.sumup.com/api/memberships/list
//   /v1/merchants/{code}                       https://developer.sumup.com/api/merchants/get
//   /v0.1/merchants/{code}/readers             https://developer.sumup.com/api/readers/list
//   /v0.1/merchants/{code}/readers/{id}/status https://developer.sumup.com/api/readers/get-status

import { api, ensureProxyEnv, redact, save } from "./sumup-lib.mjs";
ensureProxyEnv();

const me = await api("GET", "/v0.1/me");
const code = me.json?.merchant_profile?.merchant_code;
const mp = me.json?.merchant_profile ?? {};

const memberships = await api("GET", "/v0.1/memberships");
const merchant = code ? await api("GET", `/v1/merchants/${code}`) : null;
const readers = code ? await api("GET", `/v0.1/merchants/${code}/readers`) : null;

const readerStatus = [];
for (const r of readers?.json?.items ?? []) {
  const s = await api("GET", `/v0.1/merchants/${code}/readers/${r.id}/status`);
  readerStatus.push({ id: r.id, name: r.name, model: r.device?.model, status: r.status, live: s.status === 200 ? s.json : { http: s.status, body: s.json } });
}

const summary = {
  me: {
    http: me.status,
    merchant_code: code,
    country: mp.country,
    default_currency: mp.default_currency,
    locale: mp.locale,
    company_name: mp.company_name,
    top_level_keys: me.json ? Object.keys(me.json) : null,
    account: redact(me.json?.account),
  },
  memberships: {
    http: memberships.status,
    items: (memberships.json?.items ?? []).map((m) => ({
      resource_type: m.resource?.type, resource_id: m.resource?.id, resource_name: m.resource?.name,
      roles: m.roles, status: m.status,
    })),
  },
  merchant_v1: merchant ? { http: merchant.status, top_level_keys: merchant.json ? Object.keys(merchant.json) : null } : null,
  readers: readers ? { http: readers.status, count: readers.json?.items?.length, items: redact(readers.json?.items), status: redact(readerStatus) } : null,
};

console.log(JSON.stringify(summary, null, 2));
console.error(`saved ${save("s0-me.json", summary)}`);
