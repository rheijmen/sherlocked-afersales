import { CATEGORIES, MIN_CARD_AMOUNT_CENTS, reportCategoryFor, TEST_SKUS, type Host, type ReportCategory } from "@/config/app";
import { availableStock, findVariant, type Catalogue } from "@/lib/catalogue/types";
import { quotePlayers, type BookingInfo, type PlayersQuote } from "@/lib/players";

// Pure: re-check a cart against a fresh catalogue right before payment.
// Prices on the tablet may be up to a day old; the server price always wins,
// and the host sees what changed before the guest pays.

/** `giveaway`: the same item given away for free (promo, GIVEAWAY_ITEMS); price must be 0. */
/** `category`: the app tab the item was sold from; it decides the OS report category for items in several tabs. */
export type ItemLineInput = { type?: "item"; itemId: number; qty: number; priceCents: number; giveaway?: boolean; category?: string };
/** Extra players on an existing booking: one line per booking, `add` players. */
export type PlayersLineInput = { type: "players"; bookingRef: string; add: number; priceCents: number };
/**
 * "Vrij bedrag": the escape hatch for exceptions (e.g. a booking on another day). Fixed VAT rate,
 * mandatory note, no commission. Booked in Quinbook on item "Vrij bedrag 9%" / "Vrij bedrag 21%"
 * with the line price set through manualAdjustment.
 */
export type FreeLineInput = { type: "free"; id: string; amountCents: number; vat: 9 | 21; note: string };
/**
 * Pickup payment (Rik, 2026-12-11): the amount still open on an existing online Quinbook order
 * (total - totalPayed) as one cart line, "net als een extra speler". It can share the cart with any
 * other line; after the card payment that part is booked as a payment on that order.
 */
export type PickupLineInput = { type: "pickup"; iOrder: number; priceCents: number };
/** A tip for the logged-in host (src/lib/order/tip.ts): never quoted from the catalogue, never sent to Quinbook. */
export type TipLineInput = { type: "tip"; amountCents: number };
export type CartLineInput = ItemLineInput | PlayersLineInput | FreeLineInput | PickupLineInput | TipLineInput;

/** Fresh state of an order for a pickup payment, read server-side from Quinbook right before paying. */
export type PickupPayInfo = { iOrder: number; openCents: number; changed?: boolean };

export const FREE_MIN_CENTS = 100;
export const FREE_MAX_CENTS = 100_000; // EUR 1000: a typo guard, not a business rule
export const FREE_NOTE_MIN = 3;

/** Stable key of a cart line, shared by the tablet and the server. */
export const lineKey = (l: CartLineInput) =>
  l.type === "tip" ? "tip" : l.type === "pickup" ? `pickup:${l.iOrder}` : l.type === "players" ? `players:${l.bookingRef}` : l.type === "free" ? `free:${l.id}` : l.giveaway ? `giveaway:${l.itemId}` : `item:${l.itemId}`;

/** Key for a precomputed players quote (server-side Quinbook calculate). */
export const playersQuoteKey = (bookingRef: string, add: number) => `${bookingRef}:${add}`;

export type QuoteProblem = { key: string } & (
  | { reason: "not_found" }
  | { reason: "invalid_qty" }
  | { reason: "not_allowed" }
  /** The item's Quinbook tax group is not in TAX_GROUP_RATES: refused before payment. */
  | { reason: "tax_unknown" }
  | { reason: "price_changed"; priceCents: number }
  | { reason: "out_of_stock" }
  | { reason: "insufficient_stock"; available: number }
  | { reason: "booking_not_found" }
  | { reason: "players_over_max"; max: number | null }
  | { reason: "players_no_price" }
  | { reason: "players_unavailable"; message?: string }
  /** Delta EUR 0: no payment; commit through the "Geen bijbetaling" confirm instead of the cart. */
  | { reason: "players_no_payment" }
  /** Delta EUR 0.01-0.99: below SumUp's card minimum; rounding up is not allowed (Rik, 2026-12-08). */
  | { reason: "players_below_card_minimum"; priceCents: number }
  | { reason: "free_invalid"; field: "amount" | "vat" | "note" | "count" }
  /** Pickup payment: order not found, cancelled or replaced (refund/change gives a new order id). */
  | { reason: "pickup_not_found" }
  /** Pickup payment: nothing open any more (paid meanwhile). */
  | { reason: "pickup_paid" }
  | { reason: "pickup_below_card_minimum"; priceCents: number }
  /** Pickup payments are switched off on the server (PICKUP_PAY_ENABLED). */
  | { reason: "pickup_pay_off" }
  | { reason: "tip_invalid" }
);

export type QuotedLine = {
  key: string;
  /** Quinbook iStockItem / iSku; 0 for players lines. */
  itemId: number;
  sku: number;
  qty: number;
  priceCents: number;
  creditCents: number | null;
  kind: "voucher" | "merch" | "players" | "free" | "giveaway" | "pickup";
  /** Report category in Sherlocked OS (test-host override happens when the log is written). */
  category: ReportCategory;
  name: string;
  size: string | null;
  taxRate: number | null;
  /** Players lines only. */
  booking?: { ref: string; room: string; from: number; to: number };
  /** Free-amount lines only: the host's mandatory note. */
  note?: string;
  /** Pickup payment lines only: the Quinbook order the payment is recorded on. */
  pickupOrder?: number;
};

export type Quote = {
  ok: boolean;
  lines: QuotedLine[];
  totalCents: number;
  hasVoucher: boolean;
  problems: QuoteProblem[];
  /** Cart-level problems. */
  errors: ("empty" | "below_card_minimum")[];
  /** Total EUR 0.00 with only giveaway lines: confirmed without the card reader. */
  noPayment: boolean;
};

export function quoteCart(
  catalogue: Catalogue,
  rawInput: CartLineInput[],
  host: Host | null,
  bookings: Record<string, BookingInfo | null> = {},
  /** Live players prices from Quinbook (cart calculate), keyed by playersQuoteKey. Missing = price table. */
  playersQuotes: Record<string, PlayersQuote> = {},
  /** Pickup payments: fresh order state from Quinbook, keyed by iOrder. */
  pickupOrders: Record<number, PickupPayInfo | null> = {},
  /** PICKUP_PAY_ENABLED: until the OS release that accepts pickup rows is live, pickup lines are refused. */
  pickupPay = true,
): Quote {
  // Tip lines are never quoted from the catalogue (quoteWithTip in ./tip adds them to the total).
  const input = rawInput.filter((l): l is Exclude<CartLineInput, TipLineInput> => l.type !== "tip");
  const problems: QuoteProblem[] = [];
  const lines: QuotedLine[] = [];
  const errors: Quote["errors"] = [];

  // Merge duplicate lines so stock (or player count) is checked on the total.
  const merged = new Map<string, Exclude<CartLineInput, TipLineInput>>();
  for (const l of input) {
    const key = lineKey(l);
    const prev = merged.get(key);
    if (!prev) merged.set(key, { ...l });
    else if (prev.type === "players" && l.type === "players") merged.set(key, { ...prev, add: prev.add + l.add, priceCents: prev.priceCents + l.priceCents });
    else if (prev.type === "item" || prev.type === undefined) {
      if (l.type === "item" || l.type === undefined) merged.set(key, { ...prev, qty: prev.qty + l.qty });
    }
  }

  // Units per item across sold and given-away lines (one shared stock).
  const itemQty = new Map<number, number>();
  for (const l of merged.values()) if (l.type === "item" || l.type === undefined) itemQty.set(l.itemId, (itemQty.get(l.itemId) ?? 0) + l.qty);

  // One free line per cart until Quinbook is proven to keep two manualAdjustment lines on the same
  // iSku apart (orchestrator, 2026-12-09). Extra free lines are refused.
  let freeSeen = 0;
  for (const [key, l] of merged) {
    if (l.type === "pickup") {
      // The test host never pays real online orders (security review 2026-12-15).
      if (host?.test) {
        problems.push({ key, reason: "not_allowed" });
        continue;
      }
      if (!pickupPay) {
        problems.push({ key, reason: "pickup_pay_off" });
        continue;
      }
      const o = pickupOrders[l.iOrder];
      if (!o || o.changed) {
        problems.push({ key, reason: "pickup_not_found" });
        continue;
      }
      if (o.openCents <= 0) {
        problems.push({ key, reason: "pickup_paid" });
        continue;
      }
      if (o.openCents < MIN_CARD_AMOUNT_CENTS) {
        problems.push({ key, reason: "pickup_below_card_minimum", priceCents: o.openCents });
        continue;
      }
      if (o.openCents !== l.priceCents) problems.push({ key, reason: "price_changed", priceCents: o.openCents });
      lines.push({
        key,
        itemId: 0,
        sku: 0,
        qty: 1,
        priceCents: o.openCents,
        creditCents: null,
        kind: "pickup",
        category: "pickup",
        // No guest name: this text goes to SumUp (description) and into the OS report (agreed with OS).
        name: "Pickup payment",
        size: null,
        // The VAT sits on the Quinbook order's own lines; this is a payment on that order.
        taxRate: null,
        pickupOrder: o.iOrder,
      });
      continue;
    }

    if (l.type === "free" && ++freeSeen > 1) {
      problems.push({ key, reason: "free_invalid", field: "count" });
      continue;
    }
    if (l.type === "free") {
      // The test host sells test items and giveaways only (security review 2026-12-15).
      if (host?.test) {
        problems.push({ key, reason: "not_allowed" });
        continue;
      }
      const amountOk = Number.isInteger(l.amountCents) && l.amountCents >= FREE_MIN_CENTS && l.amountCents <= FREE_MAX_CENTS;
      const note = (l.note ?? "").trim();
      if (!amountOk) problems.push({ key, reason: "free_invalid", field: "amount" });
      else if (l.vat !== 9 && l.vat !== 21) problems.push({ key, reason: "free_invalid", field: "vat" });
      else if (note.length < FREE_NOTE_MIN || note.length > 200) problems.push({ key, reason: "free_invalid", field: "note" });
      else
        lines.push({
          key,
          itemId: 0,
          sku: catalogue.freeAmountSkus?.[l.vat] ?? 0,
          qty: 1,
          priceCents: l.amountCents,
          creditCents: null,
          kind: "free",
          category: "free_amount",
          name: `Vrij bedrag ${l.vat}%`,
          size: null,
          taxRate: l.vat,
          note,
        });
      continue;
    }
    if (l.type === "players") {
      if (host?.test) {
        problems.push({ key, reason: "not_allowed" });
        continue;
      }
      const b = bookings[l.bookingRef];
      if (!b) {
        problems.push({ key, reason: "booking_not_found" });
        continue;
      }
      const q = playersQuotes[playersQuoteKey(l.bookingRef, l.add)] ?? quotePlayers(catalogue.roomPrices, b, l.add);
      if (!q.ok) {
        if (q.reason === "over_max") problems.push({ key, reason: "players_over_max", max: q.max });
        else if (q.reason === "invalid_add") problems.push({ key, reason: "invalid_qty" });
        else if (q.reason === "unavailable" || q.reason === "multi_item" || q.reason === "blocked") problems.push({ key, reason: "players_unavailable", message: q.message });
        else problems.push({ key, reason: "players_no_price" });
        continue;
      }
      if (q.diffCents === 0) {
        problems.push({ key, reason: "players_no_payment" });
        continue;
      }
      if (q.diffCents < MIN_CARD_AMOUNT_CENTS) {
        problems.push({ key, reason: "players_below_card_minimum", priceCents: q.diffCents });
        continue;
      }
      if (q.diffCents !== l.priceCents) problems.push({ key, reason: "price_changed", priceCents: q.diffCents });
      lines.push({
        key,
        itemId: 0,
        sku: 0,
        qty: 1,
        priceCents: q.diffCents,
        creditCents: null,
        kind: "players",
        category: "players",
        name: `+${l.add} ${l.add > 1 ? "players" : "player"} ${b.room}`,
        size: null,
        taxRate: 9,
        booking: { ref: b.ref, room: b.room, from: b.players, to: b.players + l.add },
      });
      continue;
    }

    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50) {
      problems.push({ key, reason: "invalid_qty" });
      continue;
    }
    // Item in several tabs (Tote bag in Clothing and Shop): take the tab it was sold from.
    const found = (l.category ? findVariant(catalogue, l.itemId, (p) => p.category === l.category) : null) ?? findVariant(catalogue, l.itemId);
    if (!found) {
      problems.push({ key, reason: "not_found" });
      continue;
    }
    const { product, variant } = found;
    const giveaway = !!l.giveaway;
    if (giveaway && !findVariant(catalogue, l.itemId, (p) => !!p.giveaway)) {
      problems.push({ key, reason: "not_allowed" });
      continue;
    }
    // Test items (real EUR 1 payments) can only be sold by a test host. An item in several
    // categories is allowed when any of them is a non-test category.
    const isTest = (p: { category: string }) => CATEGORIES.find((c) => c.id === p.category)?.visibility === "test";
    if (!host?.test && !findVariant(catalogue, l.itemId, (p) => !isTest(p))) {
      problems.push({ key, reason: "not_allowed" });
      continue;
    }
    // The test host: test items (TEST_SKUS or the Test tab) and giveaways only.
    if (host?.test && !giveaway && !TEST_SKUS.includes(variant.sku) && !findVariant(catalogue, l.itemId, isTest)) {
      problems.push({ key, reason: "not_allowed" });
      continue;
    }
    const price = giveaway ? 0 : variant.priceCents;
    if (price !== l.priceCents) problems.push({ key, reason: "price_changed", priceCents: price });
    // Sold and given-away units of one item share one stock.
    const wanted = itemQty.get(l.itemId) ?? l.qty;
    const available = availableStock(variant);
    if (variant.taxRate == null) {
      console.error(`sale refused: unknown Quinbook tax group for item ${variant.itemId} (sku ${variant.sku}); add it to TAX_GROUP_RATES`);
      problems.push({ key, reason: "tax_unknown" });
    }
    if (available <= 0) problems.push({ key, reason: "out_of_stock" });
    else if (available < wanted) problems.push({ key, reason: "insufficient_stock", available });
    lines.push({
      key,
      itemId: variant.itemId,
      sku: variant.sku,
      qty: l.qty,
      priceCents: price,
      creditCents: variant.creditCents,
      kind: giveaway ? "giveaway" : product.kind,
      category: reportCategoryFor(product.name, product.category),
      name: product.name,
      size: variant.size,
      taxRate: variant.taxRate,
    });
  }

  const totalCents = lines.reduce((sum, l) => sum + l.qty * l.priceCents, 0);
  // Only giveaways: nothing to pay, confirmed without the reader. A mixed cart charges the paid lines.
  const noPayment = merged.size > 0 && totalCents === 0 && lines.length > 0 && lines.every((l) => l.kind === "giveaway");
  if (!merged.size) errors.push("empty");
  else if (!noPayment && totalCents < MIN_CARD_AMOUNT_CENTS) errors.push("below_card_minimum");

  return {
    ok: problems.length === 0 && errors.length === 0,
    lines,
    totalCents,
    hasVoucher: lines.some((l) => l.kind === "voucher"),
    problems,
    errors,
    noPayment: noPayment && problems.length === 0,
  };
}

/** Orders with a pickup payment line, so a route can read them fresh before quoting. */
export const pickupOrderIds = (input: CartLineInput[]) => [...new Set(input.flatMap((l) => (l.type === "pickup" && Number.isInteger(l.iOrder) && l.iOrder > 0 ? [l.iOrder] : [])))];

/** Booking refs used by players lines, so a route can resolve them before quoting. */
export const bookingRefs = (input: CartLineInput[]) => [...new Set(input.flatMap((l) => (l.type === "players" ? [l.bookingRef] : [])))];
