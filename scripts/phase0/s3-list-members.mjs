// s3: read-only. Lists merchant members (SumUp "profiles"/employees/operators)
// and roles, then checks whether recent POS sales and transactions can be tied
// to one of them: Sales API `user_id` against member `user.id`, and the
// Transactions API `user` email against member `user.email`.
// Output is redacted: emails masked, nicknames reduced to the first letter.
//
// Run: node scripts/phase0/s3-list-members.mjs [--sales 25] [--tx 50]
// Endpoints (all GET, read-only):
//   /v0.1/merchants/{code}/members               https://developer.sumup.com/api/members/list
//   /v0.1/merchants/{code}/roles                 https://developer.sumup.com/api/roles/list
//   /v1.0/merchants/{code}/sales                 https://developer.sumup.com/api/sales/list
//   /v2.1/merchants/{code}/transactions/history  https://developer.sumup.com/api/transactions/list

import { api, arg, ensureProxyEnv, maskEmail, merchantCode, save } from "./sumup-lib.mjs";
ensureProxyEnv();

const code = await merchantCode();
const nSales = Number(arg("sales", 25));
const nTx = Number(arg("tx", 50));
const initial = (s) => (s ? `${s.slice(0, 1)}***` : s);

// members, paged (max limit is 25: a limit of 100 returns 400 "maximum: got 100, want 25").
// Never output member `attributes`: they hold the POS login PIN in clear text.
const members = [];
let membersHttp;
for (let offset = 0; offset < 1000; offset += 25) {
  const r = await api("GET", `/v0.1/merchants/${code}/members`, { query: { offset, limit: 25 } });
  membersHttp = r.status;
  const items = r.json?.items ?? [];
  members.push(...items);
  if (r.status !== 200 || items.length < 25) break;
}
const roles = await api("GET", `/v0.1/merchants/${code}/roles`);

const byUserId = new Map(members.map((m) => [m.user?.id, m]));
const byEmail = new Map(members.filter((m) => m.user?.email).map((m) => [m.user.email.toLowerCase(), m]));
const label = (m) => (m ? `${m.user?.virtual_user ? "operator" : "user"}:${initial(m.user?.nickname) ?? maskEmail(m.user?.email)}` : null);

const sales = await api("GET", `/v1.0/merchants/${code}/sales`, { query: { pagination_limit: Math.min(nSales, 25) } });
const saleMatches = (sales.json?.items ?? []).map((s) => ({
  created_at: s.created_at, name: s.name, user_id_present: Boolean(s.user_id), member: label(byUserId.get(s.user_id)),
}));

const tx = await api("GET", `/v2.1/merchants/${code}/transactions/history`, { query: { limit: nTx, order: "descending" } });
const txUsers = {};
for (const t of tx.json?.items ?? []) {
  const m = byEmail.get(String(t.user ?? "").toLowerCase());
  const k = `${maskEmail(t.user)} -> ${label(m) ?? "no member match"}`;
  txUsers[k] = (txUsers[k] ?? 0) + 1;
}

const result = {
  merchant_code: code,
  members: {
    http: membersHttp,
    count: members.length,
    virtual_users: members.filter((m) => m.user?.virtual_user).length,
    items: members.map((m) => ({
      id: m.id, user_id: m.user?.id, email: maskEmail(m.user?.email), nickname: initial(m.user?.nickname),
      virtual_user: m.user?.virtual_user, type: m.user?.type, roles: m.roles, status: m.status,
      disabled: Boolean(m.user?.disabled_at), invite_pending: Boolean(m.invite),
    })),
  },
  roles: { http: roles.status, items: (roles.json?.items ?? []).map((r) => ({ id: r.id, name: r.name, is_predefined: r.is_predefined })) },
  sales_to_member: { http: sales.status, rows: saleMatches },
  transactions_user_to_member: { http: tx.status, counts: txUsers },
};

console.log(JSON.stringify(result, null, 2));
console.error(`saved ${save("s3-members.json", result)}`);
