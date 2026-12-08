import { CATEGORIES, MIN_CARD_AMOUNT_CENTS, type Host } from "@/config/app";
import { availableStock, findVariant, type Catalogue } from "@/lib/catalogue/types";

// Pure: re-check a cart against a fresh catalogue right before payment.
// Prices on the tablet may be up to a day old; the server price always wins,
// and the host sees what changed before the guest pays.

export type CartLineInput = { itemId: number; qty: number; priceCents: number };

export type QuoteProblem =
  | { itemId: number; reason: "not_found" }
  | { itemId: number; reason: "invalid_qty" }
  | { itemId: number; reason: "not_allowed" }
  | { itemId: number; reason: "price_changed"; priceCents: number }
  | { itemId: number; reason: "out_of_stock" }
  | { itemId: number; reason: "insufficient_stock"; available: number };

export type QuotedLine = {
  itemId: number;
  sku: number;
  qty: number;
  priceCents: number;
  creditCents: number | null;
  kind: "voucher" | "merch";
  name: string;
  size: string | null;
  taxRate: number;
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

export function quoteCart(catalogue: Catalogue, input: CartLineInput[], host: Host | null): Quote {
  const problems: QuoteProblem[] = [];
  const lines: QuotedLine[] = [];
  const errors: Quote["errors"] = [];

  // Merge duplicate lines so stock is checked on the total quantity.
  const merged = new Map<number, CartLineInput>();
  for (const l of input) {
    const prev = merged.get(l.itemId);
    merged.set(l.itemId, prev ? { ...prev, qty: prev.qty + l.qty } : { ...l });
  }

  for (const l of merged.values()) {
    if (!Number.isInteger(l.qty) || l.qty < 1 || l.qty > 50) {
      problems.push({ itemId: l.itemId, reason: "invalid_qty" });
      continue;
    }
    const found = findVariant(catalogue, l.itemId);
    if (!found) {
      problems.push({ itemId: l.itemId, reason: "not_found" });
      continue;
    }
    const { product, variant } = found;
    const cat = CATEGORIES.find((c) => c.id === product.category);
    // Test items (real EUR 1 payments) can only be sold by a test host.
    if (cat?.visibility === "test" && !host?.test) {
      problems.push({ itemId: l.itemId, reason: "not_allowed" });
      continue;
    }
    if (variant.priceCents !== l.priceCents) problems.push({ itemId: l.itemId, reason: "price_changed", priceCents: variant.priceCents });
    const available = availableStock(variant);
    if (available <= 0) problems.push({ itemId: l.itemId, reason: "out_of_stock" });
    else if (available < l.qty) problems.push({ itemId: l.itemId, reason: "insufficient_stock", available });
    lines.push({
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
