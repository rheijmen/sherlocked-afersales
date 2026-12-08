import { CATEGORIES, MIN_CARD_AMOUNT_CENTS, type Host } from "@/config/app";
import { availableStock, findVariant, type Catalogue } from "@/lib/catalogue/types";
import { quotePlayers, type BookingInfo } from "@/lib/players";

// Pure: re-check a cart against a fresh catalogue right before payment.
// Prices on the tablet may be up to a day old; the server price always wins,
// and the host sees what changed before the guest pays.

export type ItemLineInput = { type?: "item"; itemId: number; qty: number; priceCents: number };
/** Extra players on an existing booking: one line per booking, `add` players. */
export type PlayersLineInput = { type: "players"; bookingRef: string; add: number; priceCents: number };
export type CartLineInput = ItemLineInput | PlayersLineInput;

/** Stable key of a cart line, shared by the tablet and the server. */
export const lineKey = (l: CartLineInput) => (l.type === "players" ? `players:${l.bookingRef}` : `item:${l.itemId}`);

export type QuoteProblem = { key: string } & (
  | { reason: "not_found" }
  | { reason: "invalid_qty" }
  | { reason: "not_allowed" }
  | { reason: "price_changed"; priceCents: number }
  | { reason: "out_of_stock" }
  | { reason: "insufficient_stock"; available: number }
  | { reason: "booking_not_found" }
  | { reason: "players_over_max"; max: number | null }
  | { reason: "players_no_price" }
);

export type QuotedLine = {
  key: string;
  /** Quinbook iStockItem / iSku; 0 for players lines. */
  itemId: number;
  sku: number;
  qty: number;
  priceCents: number;
  creditCents: number | null;
  kind: "voucher" | "merch" | "players";
  name: string;
  size: string | null;
  taxRate: number;
  /** Players lines only. */
  booking?: { ref: string; room: string; from: number; to: number };
};

export type Quote = {
  ok: boolean;
  lines: QuotedLine[];
  totalCents: number;
  hasVoucher: boolean;
  problems: QuoteProblem[];
  /** Cart-level problems. */
  errors: ("empty" | "below_card_minimum")[];
};

export function quoteCart(
  catalogue: Catalogue,
  input: CartLineInput[],
  host: Host | null,
  bookings: Record<string, BookingInfo | null> = {},
): Quote {
  const problems: QuoteProblem[] = [];
  const lines: QuotedLine[] = [];
  const errors: Quote["errors"] = [];

  // Merge duplicate lines so stock (or player count) is checked on the total.
  const merged = new Map<string, CartLineInput>();
  for (const l of input) {
    const key = lineKey(l);
    const prev = merged.get(key);
    if (!prev) merged.set(key, { ...l });
    else if (prev.type === "players" && l.type === "players") merged.set(key, { ...prev, add: prev.add + l.add, priceCents: prev.priceCents + l.priceCents });
    else if (prev.type !== "players" && l.type !== "players") merged.set(key, { ...prev, qty: prev.qty + l.qty });
  }

  for (const [key, l] of merged) {
    if (l.type === "players") {
      const b = bookings[l.bookingRef];
      if (!b) {
        problems.push({ key, reason: "booking_not_found" });
        continue;
      }
      const q = quotePlayers(catalogue.roomPrices, b, l.add);
      if (!q.ok) {
        if (q.reason === "over_max") problems.push({ key, reason: "players_over_max", max: q.max });
        else if (q.reason === "invalid_add") problems.push({ key, reason: "invalid_qty" });
        else problems.push({ key, reason: "players_no_price" });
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
    const found = findVariant(catalogue, l.itemId);
    if (!found) {
      problems.push({ key, reason: "not_found" });
      continue;
    }
    const { product, variant } = found;
    const cat = CATEGORIES.find((c) => c.id === product.category);
    // Test items (real EUR 1 payments) can only be sold by a test host.
    if (cat?.visibility === "test" && !host?.test) {
      problems.push({ key, reason: "not_allowed" });
      continue;
    }
    if (variant.priceCents !== l.priceCents) problems.push({ key, reason: "price_changed", priceCents: variant.priceCents });
    const available = availableStock(variant);
    if (available <= 0) problems.push({ key, reason: "out_of_stock" });
    else if (available < l.qty) problems.push({ key, reason: "insufficient_stock", available });
    lines.push({
      key,
      itemId: variant.itemId,
      sku: variant.sku,
      qty: l.qty,
      priceCents: variant.priceCents,
      creditCents: variant.creditCents,
      kind: product.kind,
      name: product.name,
      size: variant.size,
      taxRate: variant.taxRate,
    });
  }

  const totalCents = lines.reduce((sum, l) => sum + l.qty * l.priceCents, 0);
  if (!merged.size) errors.push("empty");
  else if (totalCents < MIN_CARD_AMOUNT_CENTS) errors.push("below_card_minimum");

  return {
    ok: problems.length === 0 && errors.length === 0,
    lines,
    totalCents,
    hasVoucher: lines.some((l) => l.kind === "voucher"),
    problems,
    errors,
  };
}

/** Booking refs used by players lines, so a route can resolve them before quoting. */
export const bookingRefs = (input: CartLineInput[]) => [...new Set(input.flatMap((l) => (l.type === "players" ? [l.bookingRef] : [])))];
