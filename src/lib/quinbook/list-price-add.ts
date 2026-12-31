// Price of added players on a live booking: the difference in NORMAL (list) price.
// Same rule as the booking portal (sherlocked-booking-portal src/lib/list-price-add.ts); keep them equal.
//
// Quinbook applies a late discount (10 to 15% seen) to carts priced shortly before and after the
// start, over the WHOLE line. A booking paid at full price then gets CHEAPER with an extra player
// (199 paid for 4, 188.10 for 5) and the floor at 0 made that player free. So the booking must cost
// its total now + (list price new - list price current). When calculate comes out lower, the room
// line is pinned with manualAdjustment (the absolute line price), which replaces the late discount
// (checked 30 Dec 2026 in a cart on a past slot, no order).
//
// Not pinned: a booking with a coupon (a pin switches the coupon off), or a line that is missing or ambiguous.

export type CalcItem = { iSku?: number; quantity?: number; totalPrice?: number; adjustedPrice?: number | null; discount?: number | null };
export type Calc = { total: number; totalDiscount?: number | string | null; items?: CalcItem[] | null };

const round2 = (n: number) => Math.round(n * 100) / 100;

function lineOf(calc: Calc, iSku: number, quantity: number): (CalcItem & { totalPrice: number }) | null {
  const hits = (calc.items ?? []).filter((i) => i.iSku === iSku && i.quantity === quantity && typeof i.totalPrice === "number");
  return hits.length === 1 ? (hits[0] as CalcItem & { totalPrice: number }) : null;
}

/** The pin this add needs, or null to keep Quinbook's own total. Pure. */
export function planListPricePin(input: { orderTotal: number; orderDiscount: number; iSku: number; currentQty: number; newQty: number; before: Calc; after: Calc }): { targetTotal: number; linePrice: number; listDiff: number } | null {
  const { before, after, iSku } = input;
  const coupon = input.orderDiscount > 0 || [before, after].some((c) => Number(c.totalDiscount ?? 0) > 0 || (c.items ?? []).some((i) => (i.discount ?? 0) > 0));
  if (coupon) return null;
  const from = lineOf(before, iSku, input.currentQty);
  const to = lineOf(after, iSku, input.newQty);
  if (!from || !to) return null;
  const listDiff = round2(to.totalPrice - from.totalPrice);
  if (listDiff < 0) return null;
  const targetTotal = round2(input.orderTotal + listDiff);
  if (after.total >= targetTotal - 0.005) return null;
  const others = (after.items ?? []).length === 1 ? 0 : after.total - (to.adjustedPrice ?? to.totalPrice);
  const linePrice = round2(targetTotal - others);
  return linePrice > 0 ? { targetTotal, linePrice, listDiff } : null;
}
