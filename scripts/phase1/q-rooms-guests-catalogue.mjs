// Phase 1, Quinbook stream: read-only check of room prices, guests per slot and the catalogue.
// Only GET calls. Prints field names and counts, never names, emails or phone numbers.
//
// 1. Room prices: GET /v1/Event/{iEvent}/ticketpools/{iTicketpool}/prices for the current
//    "Weekdays" / "Weekends / Holidays" pools of the Beurs rooms and Brain Fog.
// 2. Guests per slot: GET /v1/Slots/event/{iEvent}/{date} (which slots are booked) plus
//    GET /v2/order?iEvent=&dateField=serviceAt (the order behind each slot) and GET /v2/order/{id}
//    (contact fields) for slots starting in a window around now (default -90..+60 min).
// 3. Catalogue: GET /v1/stock/en, categories with item counts via categoryIds.
//
// Usage: NODE_USE_ENV_PROXY=1 node scripts/phase1/q-rooms-guests-catalogue.mjs [--before 90] [--after 60]

import { api, flagValue, startLog } from "../phase0/lib.mjs";

startLog("p1-rooms-guests-catalogue");

const ROOMS = [
  { name: "The Vault", iEvent: 12770 },
  { name: "The Architect", iEvent: 12943 },
  { name: "The Alchemist", iEvent: 14287 },
  { name: "Sherlock's Brain Fog", iEvent: 21097 },
];
const TZ = "Europe/Amsterdam";
const before = Number(flagValue("--before", 90));
const after = Number(flagValue("--after", 60));
const nonEmpty = (o) =>
  o && typeof o === "object"
    ? Object.keys(o).filter((k) => o[k] !== null && o[k] !== "" && o[k] !== false && !(Array.isArray(o[k]) && !o[k].length))
    : [];
const union = (arr) => [...new Set(arr)].sort();
// Slot start/end are local wall-clock times without zone ("2026-12-08T14:00:00"); startUtc/endUtc
// came back null in this account. Convert local Amsterdam time to epoch ms.
function amsToMs(local) {
  const guess = Date.parse(`${local}Z`);
  const asAms = new Date(new Date(guess).toLocaleString("en-US", { timeZone: TZ })).getTime();
  const asUtc = new Date(new Date(guess).toLocaleString("en-US", { timeZone: "UTC" })).getTime();
  return guess - (asAms - asUtc);
}
const one = (body) => (Array.isArray(body) ? body[0] : body);

// 1. Room prices
console.log("\n# 1. Room prices (ticket pool prices, type 'total' = price per booking)");
for (const room of ROOMS) {
  const ev = await api("GET", `/v1/event/${room.iEvent}?lang=en`, undefined, { logBody: false });
  const pools = (one(ev.body)?.ticketpools ?? []).filter((p) => !p.deleted && !/^OLD/i.test(p.name));
  console.log(`\n${room.name} (event ${room.iEvent}): HTTP ${ev.status}, x-request-id ${ev.requestId}`);
  for (const p of pools) {
    const pr = await api("GET", `/v1/Event/${room.iEvent}/ticketpools/${p.iTicketPool}/prices`, undefined, { logBody: false });
    const rows = (Array.isArray(pr.body) ? pr.body : [])
      .filter((x) => !x.disabledAt)
      .sort((a, b) => a.minOrder - b.minOrder)
      .map((x) => `${x.minOrder === x.maxOrder ? x.minOrder : `${x.minOrder}-${x.maxOrder}`}p ${x.type} ${x.price}`);
    console.log(`  pool ${p.iTicketPool} "${p.name}" (sku ${p.iSku}): HTTP ${pr.status}, x-request-id ${pr.requestId}: ${rows.join(", ")}`);
  }
}

// 2. Guests per slot
const now = Date.now();
const today = new Date().toLocaleDateString("sv-SE", { timeZone: TZ });
console.log(`\n# 2. Slots overlapping -${before}..+${after} min from now (${new Date().toLocaleString("sv-SE", { timeZone: TZ })} ${TZ})`);
for (const room of ROOMS) {
  const sl = await api("GET", `/v1/Slots/event/${room.iEvent}/${today}?language=en`, undefined, { logBody: false });
  const slots = (sl.body?.slots ?? []).filter((s) => {
    const start = s.startUtc ?? amsToMs(s.start);
    const end = s.endUtc ?? amsToMs(s.end);
    return end >= now - before * 60000 && start <= now + after * 60000;
  });
  const ol = await api("GET", `/v2/order?iEvent=${room.iEvent}&dateField=serviceAt&dateFrom=${today}&dateTo=${today}&limit=100`, undefined, { logBody: false });
  const orders = ol.body?.items ?? [];
  console.log(`\n${room.name}: slots HTTP ${sl.status} (${sl.requestId}), orders HTTP ${ol.status} (${ol.requestId}); slots in window: ${slots.length}`);
  for (const s of slots) {
    const matches = orders.filter((o) => o.serviceAt === s.start);
    const line = { start: s.start, end: s.end, startUtcFromApi: s.startUtc ?? null, type: s.type, iTicketPool: s.iTicketPool, orders: matches.length };
    for (const o of matches) {
      const d = await api("GET", `/v2/order/${o.iOrder}`, undefined, { logBody: false });
      const b = d.body ?? {};
      const att = (b.tickets ?? []).flatMap((t) => t.attendees ?? t.Attendees ?? []);
      Object.assign(line, {
        orderDetail: `HTTP ${d.status} (${d.requestId})`,
        players: (b.items ?? []).filter((i) => i.slotStart === s.start).reduce((n, i) => n + (i.quantity ?? 0), 0),
        bookerFields: nonEmpty(b.customer),
        bookerHasEmail: !!b.customer?.emailAddress,
        tickets: (b.tickets ?? []).length,
        ticketFields: union((b.tickets ?? []).flatMap(nonEmpty)),
        attendees: att.length,
        attendeesWithEmail: att.filter((a) => a.emailAddress).length,
      });
    }
    console.log(" ", JSON.stringify(line));
  }
}

// 3. Catalogue
console.log("\n# 3. Catalogue: GET /v1/stock/en");
const st = await api("GET", "/v1/stock/en", undefined, { logBody: false });
const items = (st.body?.items ?? []).filter((i) => !i.deletedAt);
console.log(`HTTP ${st.status}, x-request-id ${st.requestId}; items ${items.length}; categories ${(st.body?.categories ?? []).length}`);
for (const c of st.body?.categories ?? []) {
  const n = items.filter((i) => (i.categoryIds ?? "").split(",").map((x) => x.trim()).includes(String(c.iStockCategory))).length;
  console.log(`  category ${c.iStockCategory} "${c.name}" online ${c.visibleOnline} offline ${c.visibleOffline} created ${c.createdAt}: ${n} items`);
}
const fill = (f) => items.filter((i) => i[f] !== null && i[f] !== undefined && i[f] !== "").length;
console.log(
  "  field fill:",
  JSON.stringify(Object.fromEntries(["price", "digitalValue", "totalStock", "visibleOnline", "visibleOffline", "imageMediumUrl", "categoryIds", "iStockCategory", "iTaxgroup", "iStockItemGroup"].map((f) => [f, fill(f)]))),
);
