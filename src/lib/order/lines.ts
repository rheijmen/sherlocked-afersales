import type { CartLineInput } from "./quote";

/** Untrusted request body -> typed cart lines. Unknown shapes become invalid lines the quote rejects. */
export function sanitizeLines(raw: unknown): CartLineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((l): CartLineInput => {
    const o = (l ?? {}) as Record<string, unknown>;
    if (o.type === "players") return { type: "players", bookingRef: String(o.bookingRef ?? ""), add: Number(o.add), priceCents: Number(o.priceCents) };
    if (o.type === "pickup") return { type: "pickup", iOrder: Number(o.iOrder), priceCents: Number(o.priceCents) };
    if (o.type === "free")
      return { type: "free", id: String(o.id ?? ""), amountCents: Number(o.amountCents), vat: Number(o.vat) as 9 | 21, note: String(o.note ?? "") };
    return { type: "item", itemId: Number(o.itemId), qty: Number(o.qty), priceCents: Number(o.priceCents), ...(typeof o.category === "string" ? { category: o.category.slice(0, 20) } : {}), ...(o.giveaway === true ? { giveaway: true } : {}) };
  });
}
