// "Nog een ronde?" / "Volgende keer" (route 2): a host books a room for the guest on the tablet.
// Plan and decisions: docs/streams/upsell.md section 8. Shared by server and tablet; no secrets, no guest data.

/** Discount on a slot without a discount of its own. One value: the preview price and the coupon both use it. */
export const ROUND_DISCOUNT_PERCENT = 15;
/** A slot must start at least this many minutes from now. */
export const ROUND_LEAD_MINUTES = 10;
/** The day buttons: today + 6. */
export const ROUND_DAYS = 7;
/** "Later": how far ahead a date can be picked (about six weeks). */
export const ROUND_MAX_DAYS = 42;

/** What the guest pays for one player count. priceCents < listCents: the list price is shown struck through. */
export type RoundPrice = { listCents: number; priceCents: number };

export type RoundSlot = {
  /** Quinbook iEventSlot. A repeating slot keeps the same id on every date, so it only counts together with `start`. */
  id: number;
  /** Amsterdam wall time as Quinbook gives it, "2027-01-02T19:30:00". */
  start: string;
  /** Bookable player counts (Quinbook's ticket pool limits and price rows) with their price. */
  prices: Record<number, RoundPrice>;
};

export type RoundRoom = {
  iEvent: number;
  room: string;
  slots: RoundSlot[];
  /** Why there are no slots: nothing open in Quinbook, or open but no host on the roster. */
  empty: "full" | "no_host" | null;
};
export type RoundDay = { date: string; rooms: RoundRoom[] };

export type RoundsResponse = {
  /** Amsterdam date on the server. */
  today: string;
  days: RoundDay[];
  /** L1nda could not be read: no slot is offered ("Rooster niet bereikbaar"). */
  rosterUnavailable: boolean;
};

/** Cart line for a round, as the tablet sends it. The server looks everything else up itself. */
export type RoundLineInput = { type: "round"; slotId: number; start: string; players: number; priceCents: number };

/** Why a round cannot be sold right now. */
export type RoundRefusal =
  | "slot_gone" // no longer open in Quinbook, or too soon
  | "no_host" // no host on the roster for this room and time
  | "players" // the room does not take this many players
  | "roster_unavailable" // L1nda not reachable
  | "unavailable"; // Quinbook not reachable

/** Everything the server needs to book the slot, looked up in Quinbook (never tablet input). */
export type RoundPlan = {
  iEvent: number;
  room: string;
  iSku: number;
  iEventSlot: number;
  start: string;
  end: string;
  players: number;
  listCents: number;
  priceCents: number;
  /** true: one-time 15% coupon; false: the slot has its own discount and is sold at Quinbook's price. */
  coupon: boolean;
};
export type RoundQuote = { ok: true; plan: RoundPlan; today: boolean } | { ok: false; reason: RoundRefusal };

/** Why making the booking stopped, before any payment. */
export type RoundStop =
  | { reason: "slot_gone" | "coupon_failed" | "failed" }
  /** Quinbook calculates another price than the guest saw. */
  | { reason: "price_changed"; priceCents: number };

/** How far the booking of one sale got. Kept with the in-flight sale so a crash can be cleaned up. */
export type RoundState = {
  iCoupon?: number;
  iCart?: number;
  /** Set right before the checkout call: from here on an order may exist, also without orderId. */
  checkoutAt?: string;
  orderId?: number;
  orderNumber?: string | null;
  /** Order cancelled (or never made) and coupon disabled after a stop before the sale. */
  releasedAt?: string;
  /** Confirmation mail after payment. */
  mail?: "sent" | "failed";
};

export const roundKey = (l: Pick<RoundLineInput, "slotId" | "start">) => `round:${l.slotId}:${l.start}`;
