// Pure helpers for adding players to a Quinbook booking. Mirrors the booking portal
// (SherlockedTeam/sherlocked-booking-portal: src/lib/modify.ts, cart-line-match, room-policy.ts).

export type QbOrderItem = {
  iOrderItem: number;
  iSku: number;
  quantity: number;
  slotStart?: string | null;
  iEventSlot?: number | null;
  eventName?: string | null;
};

export type QbOrder = { iOrder: number; totalPayed: number; items: QbOrderItem[] };

export type QbCartItem = { iCartItem: number; iSku: number; quantity: number; slotStart?: string | null; iEventSlot?: number | null };

export type PlayersErrorCode = "ROOM_FULL" | "MULTI_ITEM" | "UNKNOWN_ROOM" | "CART_MISMATCH" | "EMPTY_CART" | "QUINBOOK" | "INVALID_INPUT" | "DISABLED" | "CHANGED";

export class PlayersError extends Error {
  constructor(
    message: string,
    readonly code: PlayersErrorCode,
  ) {
    super(message);
    this.name = "PlayersError";
  }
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
