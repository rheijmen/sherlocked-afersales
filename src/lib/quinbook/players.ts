import "server-only";
import { playersDelta } from "@/lib/players";
import { ROOM_EVENTS } from "@/config/app";
import { amsterdamToIso } from "./bookings";
import { QuinbookError, quinbookGet, quinbookWrite } from "./client";
import { withCartLock } from "./own-cart";
import { planListPricePin, type CalcItem } from "./list-price-add";
import { DISCOUNT_LOST_MESSAGE, discountLost, matchCartLine, pickRoomItem, PlayersError, roomItems, type QbCartItem, type QbOrder } from "./players-pure";
import { readRoomLimits } from "./room-limits";

// Live price for added players, the same way the booking portal does it
// (SherlockedTeam/sherlocked-booking-portal src/lib/modify.ts):
//   POST  /v2/order/{iOrder}/to-cart                 -> parallel cart (the order itself is untouched)
//   PATCH /v2/order/cart/{iCart}/items/{iCartItem}    { quantity: current + k }
//   GET   /v2/order/cart/{iCart}/calculate            -> new total
//   A late discount makes that total too low: then PATCH { manualAdjustment } pins the line at the
//   booking's own total plus the difference in list price, and calculate must confirm it (list-price-add.ts).
//   delta = new total - order.totalPayed, floored at 0 (discount-bleed guard)
//   DELETE /v2/order/cart/{iCart} for a preview; keep it for checkout-adopt after payment.
//
// to-cart, PATCH and DELETE are writes on LIVE Quinbook (a cart, not the order), so they go
// through quinbookWrite and are refused while ORDERS_ENABLED is off. Checkout-adopt after the
// SumUp payment is commitAddPlayers() below, used by the live booker when PLAYERS_ENABLED is on.

type OrderResponse = {
  iOrder: number;
  orderNumber?: string;
  /** What the booking costs, euros. */
  total?: number;
  totalPayed: number;
  /** Discount on the booking (coupon), euros. */
  totalDiscount?: number | string | null;
  customer?: { iCustomer?: number | null } | null;
  items?: OrderItemRaw[];
  orderItems?: OrderItemRaw[];
};
type OrderItemRaw = { iOrderItem?: number; id?: number; iEvent?: number | string | null; skuName?: string | null; iSku: number; quantity: number; slotStart?: string | null; iEventSlot?: number | null; eventName?: string | null; name?: string | null };
// Quinbook names line ids iCartItem / iOrderItem, on some responses just id (quinbook stream, 2026-12-16).
type CartResponse = { iCart: number; items: (Omit<QbCartItem, "iCartItem"> & { iCartItem?: number; id?: number })[] };
type CalculateResponse = { total: number; totalDiscount?: number | string | null; items?: (CalcItem & { couponErrors?: { iCoupon?: number; error?: number }[] | null })[] | null };

export type LivePlayersDelta = {
  iCart: number | null;
  /** The order the cart was made from (the newest id when the input id had a successor). */
  iOrder: number;
  iCustomer: number | null;
  currentQty: number;
  newQty: number;
  newTotalCents: number;
  paidCents: number;
  deltaCents: number;
  max: number | null;
};

/**
 * The room of an order line. GET /v2/order/{id} gives no event name on the line, only iEvent (quinbook
 * stream T7, 2026-12-29: iEvent 12943 and skuName "Weekdays"), so the room comes from iEvent via
 * ROOM_EVENTS (the same map as today's bookings); a name on the line is the fallback. Pure.
 */
export function roomNameOf(i: { iEvent?: number | string | null; eventName?: string | null; name?: string | null }): string | null {
  const byEvent = i.iEvent != null ? ROOM_EVENTS[Number(i.iEvent)]?.room : undefined;
  return byEvent ?? i.eventName ?? i.name ?? null;
}

/** The room line that starts at this minute (Amsterdam slot time), when there is exactly one. */
function roomAtStart(order: QbOrder, startMinutes?: number | null): number | null {
  if (startMinutes == null) return null;
  const hits = roomItems(order.items).filter((i) => {
    const iso = amsterdamToIso(i.slotStart ?? "");
    return iso !== null && Date.parse(iso) / 60000 === startMinutes;
  });
  return hits.length === 1 ? hits[0].iOrderItem : null;
}

async function tryDeleteCart(iCart: number) {
  try {
    await quinbookWrite("DELETE", `/v2/order/cart/${iCart}`);
  } catch (e) {
    console.warn(`[players] cart ${iCart} cleanup failed (non-fatal)`, e instanceof Error ? e.message : e);
  }
}

type CalculateInput = {
  iOrder: number;
  iOrderItem?: number | null;
  add: number;
  keepCart?: boolean;
  /** Player count the host saw when quoting; anything else means the booking changed meanwhile. */
  expectFrom?: number;
  /** Slot start (epoch minutes) of the room line, from a today's-bookings ref; used when iOrderItem is not known. */
  startMinutes?: number | null;
  /** After the payment: the quote already checked the maximum, so a failed read of the limits must not strand a paid sale. */
  limitsCheckedBefore?: boolean;
};

/** The price of extra players. One cart at a time: a sale on another tablet could land in this one (own-cart.ts). */
export function calculateAddPlayers(input: CalculateInput): Promise<LivePlayersDelta> {
  return withCartLock(() => calculateInCart(input));
}

/** The same without the lock, for callers that hold it. */
async function calculateInCart(input: CalculateInput): Promise<LivePlayersDelta> {
  if (!Number.isInteger(input.add) || input.add < 1) throw new PlayersError("add must be a positive integer.", "INVALID_INPUT");
  const raw = await quinbookGet<OrderResponse>(`/v2/order/${input.iOrder}`);
  const order: QbOrder = {
    iOrder: raw.iOrder,
    totalPayed: raw.totalPayed,
    items: (raw.items ?? raw.orderItems ?? []).map((i) => ({ ...i, iOrderItem: Number(i.iOrderItem ?? i.id), iEvent: i.iEvent != null ? Number(i.iEvent) : null, eventName: roomNameOf(i) })),
  };
  const room = pickRoomItem(order, input.iOrderItem ?? roomAtStart(order, input.startMinutes));
  if (input.expectFrom !== undefined && room.quantity !== input.expectFrom)
    throw new PlayersError(`Booking changed: ${room.quantity} players now, ${input.expectFrom} when quoted.`, "CHANGED");
  // The limits come from Quinbook. It is not proven that Quinbook refuses a count outside them, so check here.
  const limits = await readRoomLimits(room);
  const newQty = room.quantity + input.add;
  if (limits && newQty > limits.max) throw new PlayersError(`Maximum ${limits.max} players for ${room.eventName}.`, "ROOM_FULL", limits.max);
  if (!limits && !input.limitsCheckedBefore) throw new PlayersError("Quinbook gave no player limits for this room.", "LIMITS_UNKNOWN");

  let cart: CartResponse;
  try {
    // Empty JSON body + Content-Type, as proven live (quinbook stream, 2026-12-16, order 11940904).
    cart = await quinbookWrite<CartResponse>("POST", `/v2/order/${order.iOrder}/to-cart`, {});
  } catch (e) {
    if (e instanceof QuinbookError && e.status === 0) throw new PlayersError(e.message, "DISABLED");
    throw new PlayersError(`Could not open a cart for order ${order.iOrder}`, "QUINBOOK");
  }
  try {
    const cartItems: QbCartItem[] = (cart.items ?? []).map((c) => ({ ...c, iCartItem: Number(c.iCartItem ?? c.id) }));
    const line = matchCartLine(cartItems, room, roomItems(order.items).length === 1);
    if (!Number.isInteger(line.iCartItem) || line.iCartItem <= 0) throw new PlayersError("Quinbook cart line has no id.", "CART_MISMATCH");
    const calcPath = `/v2/order/cart/${cart.iCart}/calculate`;
    const linePath = `/v2/order/cart/${cart.iCart}/items/${line.iCartItem}`;
    const before = await quinbookGet<CalculateResponse>(calcPath);
    await quinbookWrite("PATCH", linePath, { quantity: newQty });
    let calc = await quinbookGet<CalculateResponse>(calcPath);
    // Never charge back a booking's discount (T5): stop before any payment; the cart is deleted below.
    const disc = discountLost(raw, calc);
    if (disc.lost) {
      console.warn("players: blocked, the booking's discount would be lost", { iOrder: order.iOrder, iCart: cart.iCart, ...disc });
      throw new PlayersError(DISCOUNT_LOST_MESSAGE, "DISCOUNT_LOST");
    }
    if (typeof raw.total === "number") {
      const pin = planListPricePin({ orderTotal: raw.total, orderDiscount: disc.orderDiscount, iSku: line.iSku, currentQty: room.quantity, newQty, before, after: calc });
      if (pin) {
        await quinbookWrite("PATCH", linePath, {
          manualAdjustment: pin.linePrice,
          manualAdjustmentNotice: `Players ${room.quantity} to ${newQty}, After Sales app: normal price difference EUR ${pin.listDiff.toFixed(2)}, no late discount`,
        });
        calc = await quinbookGet<CalculateResponse>(calcPath);
        if (Math.abs(calc.total - pin.targetTotal) > 0.01) throw new Error(`pinned total ${calc.total} is not ${pin.targetTotal}`);
      } else if (calc.total < raw.total - 0.005) {
        // More players never make a booking cheaper. No pin possible (coupon): stop, do not give players away.
        console.warn("players: blocked, the booking would become cheaper", { iOrder: order.iOrder, iCart: cart.iCart, total: raw.total, newTotal: calc.total });
        throw new PlayersError(DISCOUNT_LOST_MESSAGE, "DISCOUNT_LOST");
      }
    }
    const newTotalCents = Math.round(calc.total * 100);
    const paidCents = Math.round(order.totalPayed * 100);
    if (!input.keepCart) await tryDeleteCart(cart.iCart);
    return {
      iCart: input.keepCart ? cart.iCart : null,
      iOrder: order.iOrder,
      iCustomer: raw.customer?.iCustomer ?? null,
      currentQty: room.quantity,
      newQty,
      newTotalCents,
      paidCents,
      deltaCents: playersDelta(newTotalCents, paidCents),
      max: limits?.max ?? null,
    };
  } catch (e) {
    await tryDeleteCart(cart.iCart);
    if (e instanceof PlayersError) throw e;
    throw new PlayersError(`Quinbook price calculation failed: ${e instanceof Error ? e.message : String(e)}`, "QUINBOOK");
  }
}

/** Quinbook's error code on a failed write: body.code or body.error.code (e.g. V2_ORDER_CHANGED, ERR_9999). Pure. */
export function quinbookErrorCode(e: unknown): string | null {
  if (!(e instanceof QuinbookError)) return null;
  const b = e.body as { code?: unknown; error?: { code?: unknown } | unknown } | null;
  const code = b && typeof b === "object" ? (b.code ?? (b.error && typeof b.error === "object" ? (b.error as { code?: unknown }).code : undefined)) : undefined;
  return typeof code === "string" ? code : null;
}

/** The successor order id from a 409 V2_ORDER_CHANGED (details.successorOrder), else null. Pure. */
export function successorOf(e: unknown): number | null {
  if (!(e instanceof QuinbookError) || e.status !== 409) return null;
  const b = e.body as { details?: { successorOrder?: unknown }; successorOrder?: unknown } | null;
  const id = Number(b?.details?.successorOrder ?? b?.successorOrder);
  return Number.isInteger(id) && id > 0 ? id : null;
}

export type CommitPlayersInput = {
  iOrder: number;
  iOrderItem: number | null;
  startMinutes?: number | null;
  add: number;
  /** Player count when quoted (line.booking.from). */
  from: number;
  /** What the guest paid for this line, in cents: Quinbook must calculate exactly this again. */
  expectedCents: number;
  saleId: string;
  hostId: string;
  location: string;
  device?: string | null;
  /** SumUp transaction code; null when nothing was paid. */
  transactionCode: string | null;
};

/**
 * Book added players AFTER the SumUp payment (PLAYERS_ENABLED). The cart is rebuilt here instead of
 * kept from the quote: a cancelled or declined payment then leaves no cart behind, and a stale cart
 * cannot be checked out. Proven route (docs/streams/quinbook.md, TEST run 11895826 -> 11896420):
 *   GET   /v2/order/{iOrder}
 *   POST  /v2/order/{iOrder}/to-cart
 *   PATCH /v2/order/cart/{iCart}/items/{iCartItem}  { quantity: from + add }
 *   GET   /v2/order/cart/{iCart}/calculate          -> must give the paid delta again, else refuse
 *   POST  /v2/order/cart/{iCart}/checkout           { iOrder, customer: { iCustomer }, silent: true, internalInfo } -> successor iOrder
 *   POST  /v2/order/{successor}/payments            { amount, paymentHandler: "sumup", reference: <SumUp code> }
 * Before the checkout at most one rebuild: on 409 V2_ORDER_CHANGED (follow details.successorOrder) or
 * ERR_9999 (never a blind retry of the same call). The sku is never changed. Every error message
 * carries the ids a person needs to repair it (order, cart, successor, SumUp code); no guest data.
 */
export function commitAddPlayers(input: CommitPlayersInput): Promise<{ orderId: number; orderNumber: string | null }> {
  return withCartLock(() => commitInCart(input));
}

async function commitInCart(input: CommitPlayersInput): Promise<{ orderId: number; orderNumber: string | null }> {
  const sumup = input.transactionCode ?? "none";
  let iOrder = input.iOrder;
  let iOrderItem = input.iOrderItem;
  const startMinutes = input.startMinutes ?? null;
  for (let round = 0; round < 2; round++) {
    const d = await calculateInCart({ iOrder, iOrderItem, startMinutes, add: input.add, keepCart: true, expectFrom: input.from, limitsCheckedBefore: true }).catch((e) => {
      throw new Error(`players: no cart for order ${iOrder} (sumup ${sumup}): ${e instanceof Error ? e.message : String(e)}`);
    });
    const iCart = d.iCart!;
    const ids = `order ${d.iOrder} cart ${iCart} sumup ${sumup}`;
    if (d.deltaCents !== input.expectedCents) {
      await tryDeleteCart(iCart);
      throw new Error(`players: price changed (paid ${input.expectedCents}, Quinbook now ${d.deltaCents} cents), nothing booked; ${ids}`);
    }
    if (!d.iCustomer) {
      await tryDeleteCart(iCart);
      throw new Error(`players: booking has no customer, nothing booked; ${ids}`);
    }
    let successor: number;
    try {
      const res = await quinbookWrite<{ iOrder: number }>(
        "POST",
        `/v2/order/cart/${iCart}/checkout`,
        {
          iOrder: d.iOrder,
          customer: { iCustomer: d.iCustomer },
          silent: true,
          internalInfo: `aftersales players +${input.add} (${d.currentQty} -> ${d.newQty}) host ${input.hostId} sale=${input.saleId} location=${input.location}${input.device ? ` device="${input.device}"` : ""} sumup=${sumup}`,
        },
        `players-checkout-${input.saleId}-${round}`,
      );
      successor = res.iOrder;
    } catch (e) {
      await tryDeleteCart(iCart);
      const next = successorOf(e);
      const code = quinbookErrorCode(e);
      if (round === 0 && (next || code === "ERR_9999")) {
        console.warn("players: rebuilding the cart", { saleId: input.saleId, iOrder: d.iOrder, iCart, successor: next, code });
        if (next) {
          // The booking was changed meanwhile: its items have new ids; the slot start still finds the room.
          iOrder = next;
          iOrderItem = null;
        }
        continue;
      }
      throw new Error(`players: checkout failed (${code ?? (e instanceof QuinbookError ? `HTTP ${e.status}` : "error")}), nothing booked; ${ids}`);
    }
    if (!Number.isInteger(successor) || successor <= 0) throw new Error(`players: checkout gave no order id, check Quinbook; ${ids}`);
    if (input.expectedCents > 0) {
      try {
        await quinbookWrite(
          "POST",
          `/v2/order/${successor}/payments`,
          { amount: input.expectedCents / 100, paymentHandler: "sumup", reference: input.transactionCode },
          `payment-${input.saleId}`,
        );
      } catch (e) {
        throw new Error(`players: booked as order ${successor} but payment not recorded (${e instanceof QuinbookError ? `HTTP ${e.status}` : "error"}); ${ids}`);
      }
    }
    const orderNumber = (await quinbookGet<OrderResponse>(`/v2/order/${successor}`).catch(() => null))?.orderNumber ?? null;
    return { orderId: successor, orderNumber };
  }
  throw new Error(`players: booking kept changing, nothing booked; order ${iOrder} sumup ${sumup}`);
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
