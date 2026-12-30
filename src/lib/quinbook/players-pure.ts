// Pure helpers for adding players to a Quinbook booking. Mirrors the booking portal
// (SherlockedTeam/sherlocked-booking-portal: src/lib/modify.ts, cart-line-match).

export type QbOrderItem = {
  iOrderItem: number;
  iSku: number;
  iEvent?: number | null;
  quantity: number;
  slotStart?: string | null;
  iEventSlot?: number | null;
  eventName?: string | null;
};

export type QbOrder = { iOrder: number; totalPayed: number; items: QbOrderItem[] };

export type QbCartItem = { iCartItem: number; iSku: number; quantity: number; slotStart?: string | null; iEventSlot?: number | null };

export type PlayersErrorCode = "ROOM_FULL" | "LIMITS_UNKNOWN" | "MULTI_ITEM" | "UNKNOWN_ROOM" | "CART_MISMATCH" | "EMPTY_CART" | "QUINBOOK" | "INVALID_INPUT" | "DISABLED" | "CHANGED" | "DISCOUNT_LOST";

export class PlayersError extends Error {
  constructor(
    message: string,
    readonly code: PlayersErrorCode,
    /** The room maximum, on ROOM_FULL. */
    readonly max: number | null = null,
  ) {
    super(message);
    this.name = "PlayersError";
  }
}

/** The one host line when adding players would lose the booking's discount (Rik, 2026-12-29). */
export const DISCOUNT_LOST_MESSAGE = "Add players is not possible for this booking. Tell the manager. | Spelers toevoegen kan niet bij deze boeking. Meld het de manager.";

const money = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/**
 * Would adding players charge back the booking's discount? (Quinbook stream T5, 2026-12-29: when the
 * booking's coupon has been disabled, to-cart silently drops it and calculate returns the full price;
 * 3 players at 15% off + 1 player came to 32.35 instead of 8.50.) Pure.
 * Blocks when the order carries a discount and the recalculated cart has none or less than the order
 * had (more players never lower a percentage or fixed discount), or when a cart line reports a coupon
 * error. Shapes from the quinbook stream's raw responses (2026-12-29): order.totalDiscount and
 * calculate.totalDiscount are numbers in euros (0 without a discount); coupon errors sit per line,
 * calculate.items[].couponErrors = null or [{ iCoupon, error }] with error a number (2 = used up,
 * 64 = bound to another customer). A silently dropped coupon shows only as totalDiscount 0.
 */
export function discountLost(order: { totalDiscount?: unknown }, calc: { totalDiscount?: unknown; items?: unknown }): { lost: boolean; orderDiscount: number; cartDiscount: number; couponErrors: number; errorCodes: number[] } {
  const orderDiscount = money(order.totalDiscount);
  const cartDiscount = money(calc.totalDiscount);
  const items = Array.isArray(calc.items) ? (calc.items as { couponErrors?: unknown }[]) : [];
  const errors = items.flatMap((i) => (Array.isArray(i?.couponErrors) ? (i.couponErrors as { error?: unknown }[]) : []));
  const errorCodes = errors.map((e) => Number(e?.error)).filter((n) => Number.isFinite(n));
  const couponErrors = errors.length;
  const lost = couponErrors > 0 || (orderDiscount > 0.004 && cartDiscount + 0.004 < orderDiscount);
  return { lost, orderDiscount, cartDiscount, couponErrors, errorCodes };
}

/** Room lines are the ones with a slot; add-ons, fees and vouchers have none. */
export const roomItems = (items: QbOrderItem[]) => items.filter((i) => !!i.slotStart);

/**
 * The room to change. Single-room booking: that room. Multi-room: the caller must name it
 * (MULTI_ITEM otherwise); an id that is not one of this order's rooms is UNKNOWN_ROOM.
 */
export function pickRoomItem(order: QbOrder, iOrderItem?: number | null): QbOrderItem {
  const rooms = roomItems(order.items);
  if (iOrderItem != null) {
    const hit = rooms.find((r) => r.iOrderItem === iOrderItem);
    if (!hit) throw new PlayersError("The requested room is not part of this booking.", "UNKNOWN_ROOM");
    return hit;
  }
  if (rooms.length === 1) return rooms[0];
  if (rooms.length === 0) throw new PlayersError("This booking has no room line.", "UNKNOWN_ROOM");
  throw new PlayersError("Name the room to change on a multi-room booking.", "MULTI_ITEM");
}

/** The room's own cart line after to-cart: same iSku and slot start (never just index 0). */
export function matchCartLine(cart: QbCartItem[], room: QbOrderItem, singleRoom: boolean): QbCartItem {
  const hits = cart.filter((c) => c.iSku === room.iSku && (c.slotStart ?? null) === (room.slotStart ?? null));
  if (hits.length === 1) return hits[0];
  const slotLines = cart.filter((c) => !!c.slotStart);
  if (!hits.length && singleRoom && slotLines.length === 1) return slotLines[0];
  if (!slotLines.length) throw new PlayersError("Quinbook returned an empty cart from to-cart.", "EMPTY_CART");
  throw new PlayersError(`No unique cart line for order item ${room.iOrderItem}; refusing to guess.`, "CART_MISMATCH");
}
