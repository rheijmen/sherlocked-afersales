import "server-only";
import { playersDelta, resolveRoomBounds } from "@/lib/players";
import { QuinbookError, quinbookGet, quinbookWrite } from "./client";
import { matchCartLine, pickRoomItem, PlayersError, roomItems, type QbCartItem, type QbOrder } from "./players-pure";

// Live price for added players, the same way the booking portal does it
// (SherlockedTeam/sherlocked-booking-portal src/lib/modify.ts):
//   POST  /v2/order/{iOrder}/to-cart                 -> parallel cart (the order itself is untouched)
//   PATCH /v2/order/cart/{iCart}/items/{iCartItem}    { quantity: current + k }
//   GET   /v2/order/cart/{iCart}/calculate            -> new total
//   delta = new total - order.totalPayed, floored at 0 (discount-bleed guard)
//   DELETE /v2/order/cart/{iCart} for a preview; keep it for checkout-adopt after payment.
//
// to-cart, PATCH and DELETE are writes on LIVE Quinbook (a cart, not the order), so they go
// through quinbookWrite and are refused while ORDERS_ENABLED is off. Checkout-adopt of the cart
// after the SumUp payment is not built: players lines stay refused by the live booker until
// Rik OKs the quinbook stream's TEST run.

type OrderResponse = {
  iOrder: number;
  totalPayed: number;
  items?: { iOrderItem: number; iSku: number; quantity: number; slotStart?: string | null; iEventSlot?: number | null; eventName?: string | null; name?: string | null }[];
};
type CartResponse = { iCart: number; items: QbCartItem[] };
type CalculateResponse = { total: number };

export type LivePlayersDelta = {
  iCart: number | null;
  currentQty: number;
  newQty: number;
  newTotalCents: number;
  paidCents: number;
  deltaCents: number;
  max: number | null;
};

async function tryDeleteCart(iCart: number) {
  try {
    await quinbookWrite("DELETE", `/v2/order/cart/${iCart}`);
  } catch (e) {
    console.warn(`[players] cart ${iCart} cleanup failed (non-fatal)`, e instanceof Error ? e.message : e);
  }
}

export async function calculateAddPlayers(input: { iOrder: number; iOrderItem?: number | null; add: number; keepCart?: boolean }): Promise<LivePlayersDelta> {
  if (!Number.isInteger(input.add) || input.add < 1) throw new PlayersError("add must be a positive integer.", "INVALID_INPUT");
  const raw = await quinbookGet<OrderResponse>(`/v2/order/${input.iOrder}`);
  const order: QbOrder = {
    iOrder: raw.iOrder,
    totalPayed: raw.totalPayed,
    items: (raw.items ?? []).map((i) => ({ ...i, eventName: i.eventName ?? i.name ?? null })),
  };
  const room = pickRoomItem(order, input.iOrderItem);
  const bounds = resolveRoomBounds(room.eventName ?? "");
  const newQty = room.quantity + input.add;
  if (bounds && newQty > bounds.max) throw new PlayersError(`Maximum ${bounds.max} players for ${room.eventName}.`, "ROOM_FULL");

  let cart: CartResponse;
  try {
    cart = await quinbookWrite<CartResponse>("POST", `/v2/order/${order.iOrder}/to-cart`);
  } catch (e) {
    if (e instanceof QuinbookError && e.status === 0) throw new PlayersError(e.message, "DISABLED");
    throw new PlayersError(`Could not open a cart for order ${order.iOrder}`, "QUINBOOK");
  }
  try {
    const line = matchCartLine(cart.items, room, roomItems(order.items).length === 1);
    await quinbookWrite("PATCH", `/v2/order/cart/${cart.iCart}/items/${line.iCartItem}`, { quantity: newQty });
    const calc = await quinbookGet<CalculateResponse>(`/v2/order/cart/${cart.iCart}/calculate`);
    const newTotalCents = Math.round(calc.total * 100);
    const paidCents = Math.round(order.totalPayed * 100);
    if (!input.keepCart) await tryDeleteCart(cart.iCart);
    return {
      iCart: input.keepCart ? cart.iCart : null,
      currentQty: room.quantity,
      newQty,
      newTotalCents,
      paidCents,
      deltaCents: playersDelta(newTotalCents, paidCents),
      max: bounds?.max ?? null,
    };
  } catch (e) {
    await tryDeleteCart(cart.iCart);
    if (e instanceof PlayersError) throw e;
    throw new PlayersError(`Quinbook price calculation failed: ${e instanceof Error ? e.message : String(e)}`, "QUINBOOK");
  }
}

/**
 * Commit a players change that costs nothing (delta EUR 0 after the floor): no card payment,
 * checkout-adopt of the parallel cart with host and reason in internalInfo.
 *
 * Intended call (booking portal reschedule.ts / modify flow, not run by this app yet):
 *   POST /v2/order/cart/{iCart}/checkout { iOrder, silent: true, internalInfo }
 *   -> Quinbook adopts the order (a successor order id may come back).
 * REFUSED for now: adopting changes a live booking, and the quinbook stream's TEST run
 * (Rik's OK pending) has to prove it first. The cart opened for the re-check is deleted.
 */
export async function commitPlayersNoPayment(input: { iOrder: number; iOrderItem?: number | null; add: number; hostId: string; location: string }): Promise<never> {
  const d = await calculateAddPlayers({ iOrder: input.iOrder, iOrderItem: input.iOrderItem, add: input.add, keepCart: true });
  if (d.iCart) await tryDeleteCart(d.iCart);
  if (d.deltaCents !== 0) throw new PlayersError(`Not free: EUR ${(d.deltaCents / 100).toFixed(2)} to pay`, "INVALID_INPUT");
  // internalInfo that the adopt will carry once enabled:
  //   `host-app players +${input.add} (${d.currentQty} -> ${d.newQty}) host=${input.hostId} location=${input.location} reason=no extra payment (delta EUR 0)`
  throw new PlayersError("Adding players without payment is not enabled until Rik OKs the TEST run (quinbook stream)", "DISABLED");
}
