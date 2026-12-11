import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { NextResponse } from "next/server";
import { getCatalogue } from "@/lib/catalogue/source";
import { ACCESS_HEADER, gateConfig } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";
import { amsterdamDate } from "@/lib/l1nda";
import { osDb, osDbEnabled } from "@/lib/os-db";
import { appendNote, decodeNote, HOST_APP_NOTE, openCentsOf, pickupNoteLine, sortPickups, toPickupOrders, type PickupOrder, type QbPickupOrder } from "@/lib/pickup";
import type { PickupPayInfo } from "@/lib/order/quote";
import { quinbookGet, quinbookWrite } from "@/lib/quinbook/client";

const on = (v: string | undefined) => /^(1|true|on|yes)$/i.test((v ?? "").trim());
export const pickupEnabled = (env: Record<string, string | undefined> = process.env) => on(env.PICKUP_ENABLED);
/** PICKUP_PAY_ENABLED: open amounts may go in the cart. Off on production until OS migration 0020 is live. */
export const pickupPayEnabled = (env: Record<string, string | undefined> = process.env) => on(env.PICKUP_PAY_ENABLED);
const noteEnabled = (env: Record<string, string | undefined> = process.env) => on(env.PICKUP_NOTE_ENABLED);
/** YYYY-MM-DD. Default 2027-01-10 (Rik, 2026-12-10: "nu even 10 jan 2027 aanhouden"); PICKUP_SINCE overrides. */
export const PICKUP_SINCE_DEFAULT = "2027-01-10";
export const pickupSince = (env: Record<string, string | undefined> = process.env) => {
  const v = (env.PICKUP_SINCE ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : PICKUP_SINCE_DEFAULT;
};

/** Off, or (live) not behind the access check: refuse. Demo data is fake and stays available. */
export function pickupRefusal(req: Request, env: Record<string, string | undefined> = process.env): NextResponse | null {
  if (!pickupEnabled(env)) return NextResponse.json({ error: "pickup_disabled" }, { status: 503 });
  if (serverEnv().dataMode === "demo") return null;
  if (!gateConfig(env).enabled) return NextResponse.json({ error: "guest_data_locked", reason: "access_check_off" }, { status: 503 });
  const a = req.headers.get(ACCESS_HEADER);
  if (a !== "ip" && a !== "device") return NextResponse.json({ error: "guest_data_locked", reason: "not_allowed" }, { status: 401 });
  return null;
}

// ---- demo ----
const demoCollected = new Map<number, number>();
/** Demo only: orders whose open amount was "paid" through the simulated cart (per instance, like demoCollected). */
const demoPaid = new Set<number>();
export function markDemoPaid(ids: number[]) {
  if (serverEnv().dataMode !== "demo") return false;
  for (const id of ids) demoPaid.add(id);
  return true;
}
function demoOrders(today: string): QbPickupOrder[] {
  return demoOrdersRaw(today).map((o) => (demoPaid.has(o.iOrder) ? { ...o, totalPayed: o.total } : o));
}
function demoOrdersRaw(today: string): QbPickupOrder[] {
  const paid = { vendorType: "online", total: 50, totalPayed: 50 };
  return [
    { iOrder: 900001, ...paid, serviceAt: `${today}T18:00:00`, customer: { firstName: "Julia", lastName: "Schneider", emailAddress: "julia.schneider@example.com" }, orderItems: [{ iOrderItem: 1, type: "stockitems", iSku: 950048, quantity: 1 }, { iOrderItem: 2, type: "ticketpools", iEvent: 14287, quantity: 4 }] },
    { iOrder: 900002, ...paid, serviceAt: `${today}T20:15:00`, customer: { firstName: "Lucas", lastName: "Martin", emailAddress: "lucas.martin@example.com" }, orderItems: [{ iOrderItem: 3, type: "stockitems", iSku: 950048, quantity: 2 }, { iOrderItem: 5, type: "ticketpools", iEvent: 12943, quantity: 2 }] },
    // Booking 100 paid at the desk, hat added later and not paid: 25.00 open on the order.
    { iOrder: 900003, vendorType: "onsite", total: 125, totalPayed: 100, serviceAt: "2026-12-01T19:00:00", customer: { firstName: "Emma", lastName: "Laurent", emailAddress: "emma.laurent@example.com" }, orderItems: [{ iOrderItem: 4, type: "stockitems", iSku: 950048, quantity: 1 }, { iOrderItem: 6, type: "ticketpools", iEvent: 12770, quantity: 4 }] },
    // Two items, part of the order still open: the amount belongs to the whole order.
    { iOrder: 900004, vendorType: "online", total: 160, totalPayed: 122.5, serviceAt: `${today}T21:30:00`, customer: { firstName: "Noah", lastName: "Visser", emailAddress: "noah.visser@example.com" }, orderItems: [{ iOrderItem: 7, type: "stockitems", iSku: 950048, quantity: 1 }, { iOrderItem: 8, type: "stockitems", iSku: 950054, quantity: 1 }, { iOrderItem: 9, type: "ticketpools", iEvent: 14287, quantity: 3 }] },
  ];
}

async function merchMap() {
  const cat = await getCatalogue();
  const m = new Map<number, { name: string; size: string | null }>();
  for (const p of cat.products) if (p.category === "clothing" || p.category === "shop" || p.category === "specials") for (const v of p.variants) m.set(v.sku, { name: p.name, size: v.size });
  return m;
}

/** OS store for "collected" (os stream migration). Missing table -> null. */
async function osStore() {
  if (!osDbEnabled()) return null;
  const sql = await osDb();
  const [{ reg }] = (await sql.query("select to_regclass('public.aftersales_pickups')::text as reg", [])) as { reg: string | null }[];
  return reg ? sql : null;
}

async function listRange(from: string, to: string): Promise<QbPickupOrder[]> {
  const all: QbPickupOrder[] = [];
  for (let offset = 0; offset < 5000; offset += 100) {
    let j: QbPickupOrder[] | { items?: QbPickupOrder[]; data?: QbPickupOrder[] };
    try {
      j = await quinbookGet(`/v2/order?dateField=serviceAt&dateFrom=${from}&dateTo=${to}&sort=service_at&direction=asc&limit=100&offset=${offset}`);
    } catch (e) {
      throw new Error(`Quinbook order list failed (HTTP ${(e as { status?: number }).status ?? 0})`);
    }
    const rows = Array.isArray(j) ? j : (j.items ?? j.data ?? []);
    all.push(...rows);
    if (rows.length < 100) break;
  }
  return all;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
let cache: { at: number; list: PickupOrder[] } | null = null;

export async function openPickups(): Promise<{ orders: PickupOrder[]; store: boolean }> {
  const today = amsterdamDate(new Date());
  if (serverEnv().dataMode === "demo") {
    return { orders: sortPickups(toPickupOrders(demoOrders(today), { since: "2026-01-01", merch: await merchMap(), appOrderIds: new Set(), collected: demoCollected }), today), store: true };
  }
  const since = pickupSince();
  const sql = await osStore().catch(() => null);
  if (!since) return { orders: [], store: !!sql };
  if (cache && Date.now() - cache.at < 2 * 60_000) return { orders: cache.list, store: !!sql };
  const raw = await listRange(since, addDays(today, 14));
  const ids = raw.map((o) => o.iOrder);
  const appOrderIds = new Set<number>();
  const collected = new Map<number, number>();
  if (osDbEnabled() && ids.length) {
    const db = await osDb();
    for (const r of await db.query(APP_SALE_ORDERS_SQL, [ids.map(String)])) appOrderIds.add(Number(r.quinbook_order_id));
    if (sql)
      for (const r of await sql.query("select quinbook_order_item_id, sum(qty)::int as q from aftersales_pickups where quinbook_order_id = any($1::text[]) group by quinbook_order_item_id", [ids.map(String)]))
        collected.set(Number(r.quinbook_order_item_id), Number(r.q));
  }
  const list = sortPickups(toPickupOrders(raw, { since, merch: await merchMap(), appOrderIds, collected }), today);
  cache = { at: Date.now(), list };
  return { orders: list, store: !!sql };
}

export type CollectInput = { collectId: string; iOrder: number; lines: { iOrderItem: number; qty: number }[]; hostId: string; hostName: string; device: string | null };
export type CollectResult = { ok: true; note: "written" | "off" | "failed" } | { ok: false; error: "pickup_store_missing" | "not_open" | "too_many" | "order_cancelled"; status: number };

export async function collect(input: CollectInput): Promise<CollectResult> {
  const today = amsterdamDate(new Date());
  if (serverEnv().dataMode === "demo") {
    const open = toPickupOrders(demoOrders(today), { since: "2026-01-01", merch: await merchMap(), appOrderIds: new Set(), collected: demoCollected }).find((o) => o.iOrder === input.iOrder);
    if (!open) return { ok: false, error: "not_open", status: 409 };
    for (const l of input.lines) {
      const line = open.lines.find((x) => x.iOrderItem === l.iOrderItem);
      if (!line || l.qty < 1 || l.qty > line.open) return { ok: false, error: "too_many", status: 409 };
    }
    for (const l of input.lines) demoCollected.set(l.iOrderItem, (demoCollected.get(l.iOrderItem) ?? 0) + l.qty);
    return { ok: true, note: "off" };
  }
  const sql = await osStore();
  if (!sql) return { ok: false, error: "pickup_store_missing", status: 503 };
  const since = pickupSince() ?? "9999-12-31";
  const detail = await quinbookGet<QbPickupOrder & { items?: QbPickupOrder["orderItems"] }>(`/v2/order/${input.iOrder}`);
  if (detail.cancelled || detail.status === 8) return { ok: false, error: "order_cancelled", status: 409 };
  const order: QbPickupOrder = { ...detail, orderItems: detail.items ?? detail.orderItems, iOrder: input.iOrder };
  const collectedRows = await sql.query("select quinbook_order_item_id, sum(qty)::int as q from aftersales_pickups where quinbook_order_id = $1 group by quinbook_order_item_id", [String(input.iOrder)]);
  const collected = new Map(collectedRows.map((r) => [Number(r.quinbook_order_item_id), Number(r.q)]));
  const appIds = new Set<number>((await sql.query(APP_SALE_ORDERS_SQL, [[String(input.iOrder)]])).map((r) => Number(r.quinbook_order_id)));
  const open = toPickupOrders([order], { since, merch: await merchMap(), appOrderIds: appIds, collected })[0];
  if (!open || HOST_APP_NOTE.test(detail.internalInfo ?? "")) return { ok: false, error: "not_open", status: 409 };
  for (const l of input.lines) {
    const line = open.lines.find((x) => x.iOrderItem === l.iOrderItem);
    if (!line || !Number.isInteger(l.qty) || l.qty < 1 || l.qty > line.open) return { ok: false, error: "too_many", status: 409 };
  }
  const at = new Date();
  for (const l of input.lines) {
    const line = open.lines.find((x) => x.iOrderItem === l.iOrderItem)!;
    await sql.query(
      // Schema: os stream migration 0019 (crm-portal PR 39).
      `insert into aftersales_pickups (collect_id, quinbook_order_id, quinbook_order_item_id, sku, product_name, qty, host_id, host_name, device, collected_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) on conflict (quinbook_order_item_id, collect_id) do nothing`,
      [input.collectId, String(input.iOrder), String(l.iOrderItem), String(line.sku), line.size ? `${line.name} · ${line.size}` : line.name, l.qty, input.hostId, input.hostName, input.device ?? "", at.toISOString()],
    );
  }
  cache = null;
  if (!noteEnabled()) return { ok: true, note: "off" };
  // Mirror into Quinbook (unproven until the quinbook stream's TEST with Rik's OK): PATCH flags
  // replaces the whole note, so read -> decode -> append -> write back; re-read once right before.
  try {
    const hm = new Intl.DateTimeFormat("nl-NL", { timeZone: "Europe/Amsterdam", dateStyle: "short", timeStyle: "short" }).format(at);
    const lineText = pickupNoteLine(hm, input.lines.map((l) => { const x = open.lines.find((y) => y.iOrderItem === l.iOrderItem)!; return { qty: l.qty, name: x.name, size: x.size }; }), input.hostName);
    // PATCH replaces the whole note; Quinbook returns changeLog [{type:"internalInfo", old, update}]
    // (quinbook stream, 2026-12-10). If `old` differs from what we read, someone edited the note in
    // between: re-read once and write again with both edits.
    for (let attempt = 0; attempt < 2; attempt++) {
      const fresh = await quinbookGet<{ internalInfo?: string | null }>(`/v2/order/${input.iOrder}`);
      if (decodeNote(fresh.internalInfo).includes(lineText)) break; // already written (retry)
      const res = await quinbookWrite<{ changeLog?: { type?: string; old?: string | null }[] }>("PATCH", `/v2/order/${input.iOrder}/flags`, { internalInfo: appendNote(fresh.internalInfo, lineText) }, `pickup-${input.collectId}-${attempt}`);
      const old = res?.changeLog?.find((c) => c.type === "internalInfo")?.old;
      if (old == null || decodeNote(old) === decodeNote(fresh.internalInfo)) break;
    }
    await sql.query("update aftersales_pickups set note_written = true where collect_id = $1", [input.collectId]);
    return { ok: true, note: "written" };
  } catch (e) {
    console.error("pickup note failed", { iOrder: input.iOrder, status: (e as { status?: number }).status ?? 0 });
    return { ok: true, note: "failed" };
  }
}

/**
 * Orders the host app created itself (never pickups). A pickup PAYMENT is logged with that order's id
 * too (product_id "pickup-payment:<id>"), so it must not hide the order from Pickup.
 */
export const APP_SALE_ORDERS_SQL = `select s.quinbook_order_id from aftersales_sales s
  where s.quinbook_order_id = any($1::text[])
    and not exists (select 1 from aftersales_sale_lines l where l.sale_id = s.sale_id and l.product_id = 'pickup-payment:' || s.quinbook_order_id)`;

/** After a pickup payment this instance shows the new state at once (others within 2 minutes). */
export function invalidatePickupCache() {
  cache = null;
}

// Quinbook statuses that mean "not this order any more": 8 cancelled, 102 changed (replaced by a
// successor order after a refund or an adopt, docs/streams/quinbook.md).
const GONE_STATUSES = new Set([8, 102]);

/**
 * Fresh state of orders for a pickup payment, read from Quinbook right before the card payment.
 * A cancelled or replaced order is reported as changed: the host reopens Pickup, where the successor
 * order (if it has pickup items) shows up with its own id and amount.
 */
export async function pickupPayInfos(ids: number[]): Promise<Record<number, PickupPayInfo | null>> {
  const out: Record<number, PickupPayInfo | null> = {};
  for (const id of ids) {
    try {
      const o =
        serverEnv().dataMode === "demo"
          ? (demoOrders(amsterdamDate(new Date())).find((d) => d.iOrder === id) ?? null)
          : await quinbookGet<QbPickupOrder>(`/v2/order/${id}`);
      if (!o) {
        out[id] = null;
        continue;
      }
      const changed = !!o.cancelled || (o.status != null && GONE_STATUSES.has(o.status));
      out[id] = { iOrder: id, openCents: openCentsOf(o) ?? 0, changed };
    } catch {
      out[id] = null;
    }
  }
  return out;
}
