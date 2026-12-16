// Pickup (Rik, 2026-12-10): items a guest ordered and paid ONLINE (an upsell on their booking) and
// collects at the desk. Quinbook has no "collected" state, so that lives in Sherlocked OS
// (aftersales_pickups). Stock is not touched: Quinbook lowers it at the sale and has no stock write.
//
// A line is open when: the order has a booking line (ticketpools; upsells are always tied to a
// booking), the order is not cancelled, vendorType is not "onsite" (desk/backend/host-app
// orders are handed over on the spot), the order is paid (totalPayed >= total), the order is not a
// host-app sale (OS quinbook_order_id, or the "host-app sale=" note), the line is type "stockitems"
// with an iSku of our merch catalogue, the order date is on/after PICKUP_SINCE, and OS has not
// recorded the full quantity as collected.

import { maskEmail, shortName } from "@/lib/format";

export type QbPickupItem = { iOrderItem?: number | null; type?: string | null; iSku?: number | null; skuName?: string | null; quantity?: number | null; iEvent?: number | null; slotStart?: string | null };
export type QbPickupOrder = {
  iOrder: number;
  cancelled?: boolean | null;
  status?: number | null;
  vendorType?: string | null;
  total?: number | null;
  totalPayed?: number | null;
  serviceAt?: string | null;
  createdAt?: string | null;
  internalInfo?: string | null;
  customer?: { firstName?: string | null; lastName?: string | null; emailAddress?: string | null } | null;
  orderItems?: QbPickupItem[] | null;
};

export type PickupLine = { iOrderItem: number; sku: number; name: string; size: string | null; ordered: number; collected: number; open: number };
/** openCents: what is still open on the WHOLE Quinbook order (total - totalPayed), in cents; Quinbook
 *  cannot split it per item. 0 when paid; null when Quinbook gave no totals (unpaid, amount unknown). */
export type PickupOrder = { iOrder: number; date: string; shortName: string; maskedEmail: string; unpaid: boolean; openCents: number | null; lines: PickupLine[] };

/** Open amount on an order in cents (Quinbook amounts are euros with decimals). */
export function openCentsOf(o: { total?: number | null; totalPayed?: number | null }): number | null {
  if (typeof o.total !== "number" || typeof o.totalPayed !== "number") return null;
  return Math.max(0, Math.round(o.total * 100) - Math.round(o.totalPayed * 100));
}

export const HOST_APP_NOTE = /^\s*host-app sale=/;
const CANCELLED_STATUSES = new Set([8]); // 8 = cancelled (quinbook stream); refunded orders are not paid in full

/** Pure: Quinbook orders -> open pickup orders. `merch`: iSku -> display name/size from our catalogue. */
export function toPickupOrders(
  orders: QbPickupOrder[],
  opts: { since: string; merch: Map<number, { name: string; size: string | null }>; appOrderIds: Set<number>; collected: Map<number, number> },
): PickupOrder[] {
  const out: PickupOrder[] = [];
  for (const o of orders) {
    if (o.cancelled || (o.status != null && CANCELLED_STATUSES.has(o.status))) continue;
    // Online upsells and items staff added to a booking both count (Rik, 2026-12-10); items added
    // later may be unpaid: shown with "Nog betalen".
    const openCents = openCentsOf(o);
    const unpaid = openCents !== 0;
    if (opts.appOrderIds.has(o.iOrder) || HOST_APP_NOTE.test(o.internalInfo ?? "")) continue;
    // Real pickups are Quinbook's own upsell in the booking flow: always on an order with a booking line.
    if (!(o.orderItems ?? []).some((it) => it.type === "ticketpools")) continue;
    const date = (o.serviceAt || o.createdAt || "").slice(0, 10);
    if (!date || date < opts.since) continue;
    const lines: PickupLine[] = [];
    for (const it of o.orderItems ?? []) {
      if (it.type !== "stockitems" || it.iSku == null || it.iOrderItem == null) continue;
      const m = opts.merch.get(Number(it.iSku));
      if (!m) continue; // gift cards, vouchers, fees
      const ordered = Number(it.quantity) || 0;
      const collected = Math.min(ordered, opts.collected.get(Number(it.iOrderItem)) ?? 0);
      if (ordered - collected <= 0) continue;
      lines.push({ iOrderItem: Number(it.iOrderItem), sku: Number(it.iSku), name: m.name, size: m.size, ordered, collected, open: ordered - collected });
    }
    if (!lines.length) continue;
    const c = o.customer ?? {};
    out.push({ iOrder: o.iOrder, date: (o.serviceAt || o.createdAt || "").slice(0, 16), shortName: shortGuest(c), maskedEmail: c.emailAddress ? maskEmail(c.emailAddress) : "", unpaid, openCents, lines });
  }
  return out;
}

/** "Julia S." from a Quinbook customer; "Gast" without a name. */
export function shortGuest(c: QbPickupOrder["customer"]): string {
  const full = [c?.firstName, c?.lastName].map((x) => (x ?? "").trim()).filter(Boolean).join(" ");
  return full ? shortName(full) : "Gast";
}

/** Sort: today first, then overdue (newest first), then upcoming (soonest first). */
export function sortPickups(list: PickupOrder[], today: string): PickupOrder[] {
  const rank = (d: string) => (d.slice(0, 10) === today ? 0 : d.slice(0, 10) < today ? 1 : 2);
  return [...list].sort((a, b) => rank(a.date) - rank(b.date) || (rank(a.date) === 1 ? b.date.localeCompare(a.date) : a.date.localeCompare(b.date)));
}

/** internalInfo comes back HTML-encoded; decode the common entities before appending. */
export function decodeNote(s: string | null | undefined): string {
  return (s ?? "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function pickupNoteLine(at: string, lines: { qty: number; name: string; size: string | null }[], host: string): string {
  const what = lines.map((l) => `${l.qty}x ${l.name}${l.size ? ` · ${l.size}` : ""}`).join(", ");
  return `[Pickup ${at}] ${what} collected by ${host}`;
}

export function appendNote(current: string | null | undefined, line: string): string {
  const base = decodeNote(current).trimEnd();
  return base ? `${base}\n${line}` : line;
}
