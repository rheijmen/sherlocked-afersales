// Q6: is Brain Fog in the same Quinbook company as the Beurs rooms? Read-only.
//
// Why it matters: GET /v1/coupons/find/{code} documents that coupons of other companies are
// masked as COUPON_NOT_FOUND, so a coupon only works inside the company that issued it.
//
// 1. GET /v1/me?compact=true    -> active company + switchable companies (switch_company grant).
// 2. GET /v1/event?onlyactive=true&forbackend=false  (falls back to /v1/event/0)
//      -> all events of the active company: iEvent, name, location, ticket pools with iSku,
//         taxRate and iTaxGroup (the 9% tax group id is needed for the Q1 cash coupon).
// 3. GET /v1/slots/calendar/{date} for one date (events part only; slots/bookings not printed).
// 4. GET /v1/event/{iEvent}/coupons for matched events (route from changelog, not in swagger).
//
// Usage: node --env-file=.env scripts/phase0/q6-companies-products.mjs [--date 2026-12-15]

import { api, flagValue, saveJson, show, startLog } from "./lib.mjs";

startLog("q6-companies-products");
const MATCH = { brainFog: /brain\s*-?\s*fog/i, beurs: /beurs/i };

const me = await api("GET", "/v1/me?compact=true");
show("GET /v1/me?compact=true", me, 3000);

let ev = await api("GET", "/v1/event?onlyactive=true&forbackend=false", undefined, { logBody: false });
show("GET /v1/event?onlyactive=true&forbackend=false", ev, 0);
if (!ev.ok) {
  ev = await api("GET", "/v1/event/0?onlyactive=true&forbackend=false", undefined, { logBody: false });
  show("GET /v1/event/0 (fallback)", ev, 600);
}
const events = Array.isArray(ev.body) ? ev.body : ev.body?.items ?? ev.body?.events ?? [];
const rows = events.map((e) => ({
  iEvent: e.iEvent,
  name: e.name,
  shortname: e.shortname,
  type: e.type,
  company: typeof e.company === "object" ? e.company?.name ?? e.company?.iCompany : e.company,
  iEventLocation: e.iEventLocation,
  locationName: e.locationName,
  locationCity: e.locationCity,
  selling: e.selling,
  ticketpools: (e.ticketpools ?? []).map((t) => ({ iTicketPool: t.iTicketPool, name: t.name, iSku: t.iSku, price: t.price, taxRate: t.taxRate, iTaxGroup: t.iTaxGroup })),
}));
console.log(`events in active company: ${rows.length}`);
console.table(rows.map((r) => ({ iEvent: r.iEvent, name: r.name, type: r.type, location: r.locationName, pools: r.ticketpools.length })));
const brainFog = rows.filter((r) => MATCH.brainFog.test(`${r.name} ${r.shortname}`));
const beurs = rows.filter((r) => MATCH.beurs.test(`${r.name} ${r.shortname} ${r.locationName}`));
console.log("Brain Fog matches:", JSON.stringify(brainFog, null, 2));
console.log("Beurs matches:", JSON.stringify(beurs, null, 2));
const taxGroups = {};
for (const r of rows) for (const t of r.ticketpools) if (t.iTaxGroup != null) (taxGroups[`${t.iTaxGroup} @ ${t.taxRate}%`] ??= new Set()).add(r.name);
console.log("Tax groups seen on ticket pools:", JSON.stringify(Object.fromEntries(Object.entries(taxGroups).map(([k, v]) => [k, [...v]])), null, 2));

const date = flagValue("--date", new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10));
const ddmmyyyy = date.split("-").reverse().join("-");
const cal = await api("GET", `/v1/slots/calendar/${ddmmyyyy}?lang=en&timezone=Europe/Amsterdam`, undefined, { logBody: false });
show(`GET /v1/slots/calendar/${ddmmyyyy}`, cal, 0);
const calEvents = (cal.body?.events ?? []).map((e) => ({ iEvent: e.iEvent, name: e.name, locationName: e.locationName }));
console.log("Calendar events:", JSON.stringify(calEvents));

const eventCoupons = {};
for (const r of [...brainFog, ...beurs]) {
  const c = await api("GET", `/v1/event/${r.iEvent}/coupons`, undefined, { logBody: false });
  const n = Array.isArray(c.body) ? c.body.length : c.body?.items?.length ?? c.body?.total;
  console.log(`GET /v1/event/${r.iEvent}/coupons: HTTP ${c.status}, x-request-id ${c.requestId}, count ${n}`);
  eventCoupons[r.iEvent] = { status: c.status, requestId: c.requestId, count: n };
}

saveJson("q6-events.json", {
  me: { status: me.status, requestId: me.requestId, body: me.body },
  eventsRequestId: ev.requestId,
  events: rows,
  brainFog,
  beurs,
  calendar: { date, status: cal.status, requestId: cal.requestId, events: calEvents },
  eventCoupons,
});
