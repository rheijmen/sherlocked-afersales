import type { CartLineInput } from "./quote";

/** Untrusted request body -> typed cart lines. Unknown shapes become invalid lines the quote rejects. */
export function sanitizeLines(raw: unknown): CartLineInput[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((l): CartLineInput => {
    const o = (l ?? {}) as Record<string, unknown>;
    if (o.type === "tip") return { type: "tip", amountCents: Number(o.amountCents) };
    if (o.type === "round") return { type: "round", slotId: Number(o.slotId), start: String(o.start ?? ""), players: Number(o.players), priceCents: Number(o.priceCents) };
    if (o.type === "players") return { type: "players", bookingRef: String(o.bookingRef ?? ""), add: Number(o.add), priceCents: Number(o.priceCents) };
    if (o.type === "free")
      return { type: "free", id: String(o.id ?? ""), amountCents: Number(o.amountCents), vat: Number(o.vat) as 9 | 21, note: String(o.note ?? "") };
    return { type: "item", itemId: Number(o.itemId), qty: Number(o.qty), priceCents: Number(o.priceCents), ...(typeof o.category === "string" ? { category: o.category.slice(0, 20) } : {}), ...(o.giveaway === true ? { giveaway: true } : {}) };
  });
}

/** Per-request limits (security review 2026-12-15): each players line costs live Quinbook calls. */
export const MAX_LINES = 30;
export const MAX_PLAYERS_LINES = 1;

/** Too many lines in an untrusted body, checked before any pricing or Quinbook call. */
export function lineLimitProblem(raw: unknown): "too_many_lines" | "too_many_players_lines" | null {
  if (!Array.isArray(raw)) return null;
  if (raw.length > MAX_LINES) return "too_many_lines";
  const players = raw.filter((l) => (l as { type?: unknown } | null)?.type === "players").length;
  return players > MAX_PLAYERS_LINES ? "too_many_players_lines" : null;
}
