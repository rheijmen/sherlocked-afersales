// Upsell stream, read-only probe: open slots and prices per room for one day.
// GET calls only. Prints counts, times, slot types and prices; never names, emails or order data.
// Usage: NODE_USE_ENV_PROXY=1 node scripts/upsell/u1-open-slots.mjs [yyyy-MM-dd]
import { api, startLog } from "../phase0/lib.mjs";

const ROOMS = { 12943: "The Architect", 12770: "The Vault", 14287: "The Alchemist", 21097: "Sherlock's Brain Fog" };
const day = process.argv[2] || new Date().toISOString().slice(0, 10);
const [y, m, d] = day.split("-");
startLog("u1-open-slots");

// 1. What does Quinbook's own API description say about slot routes and permissions?
const doc = await api("GET", "/v1/doc/structure", undefined, { logBody: false });
console.log(`doc/structure: HTTP ${doc.status}, x-request-id ${doc.requestId}`);
const flat = JSON.stringify(doc.body || {});
const routes = new Set();
for (const mt of flat.matchAll(/"(?:path|route|url)"\s*:\s*"([^"]*[Ss]lot[^"]*)"/g)) routes.add(mt[1]);
console.log("slot routes in doc:", [...routes]);

// 2. Company calendar for the day (all rooms in one call).
const cal = await api("GET", `/v1/Slots/calendar/${d}-${m}-${y}?timezone=Europe/Amsterdam`, undefined, { logBody: false });
console.log(`calendar ${day}: HTTP ${cal.status}, x-request-id ${cal.requestId}`);
const calList = Array.isArray(cal.body) ? cal.body : cal.body?.data || cal.body?.items || [];
if (calList[0]) console.log("calendar slot keys:", Object.keys(calList[0]).join(","));

// 3. Per room: slot list (types, times, pool) and the pool price per player count.
for (const [ev, name] of Object.entries(ROOMS)) {
  const s = await api("GET", `/v1/Slots/event/${ev}/${day}`, undefined, { logBody: false });
  const list = Array.isArray(s.body) ? s.body : s.body?.data || [];
  console.log(`\n${name} (${ev}) slots: HTTP ${s.status}, x-request-id ${s.requestId}, n=${list.length}`);
  if (list[0]) console.log("  slot keys:", Object.keys(list[0]).join(","));
  const pools = new Set();
  for (const sl of list) {
    pools.add(sl.iTicketPool);
    const cap = ["maxPersons", "capacity", "seats", "available", "availableSeats", "freeSeats", "bookCount"]
      .filter((k) => k in sl).map((k) => `${k}=${sl[k]}`).join(" ");
    console.log(`  ${sl.start} - ${sl.end}  type=${sl.type}  pool=${sl.iTicketPool}  iEventSlot=${sl.iEventSlot ?? sl.id}  ${cap}`);
  }
  for (const p of pools) {
    if (!p) continue;
    const pr = await api("GET", `/v1/Event/${ev}/ticketpools/${p}/prices`, undefined, { logBody: false });
    const rows = (Array.isArray(pr.body) ? pr.body : pr.body?.data || []).filter((r) => !r.disabledAt);
    console.log(`  pool ${p} prices: HTTP ${pr.status}, x-request-id ${pr.requestId}:`,
      rows.map((r) => `${r.minOrder}p=${r.price ?? r.total ?? r.amount}`).join(" "));
  }
}
