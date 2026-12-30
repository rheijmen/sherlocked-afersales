import "server-only";
import { serverEnv } from "@/lib/env";
import { bookingByRef } from "@/lib/guests";
import type { BookingInfo, PlayersQuote } from "@/lib/players";
import { calculateAddPlayers } from "@/lib/quinbook/players";
import { PlayersError } from "@/lib/quinbook/players-pure";
import { bookingRefs, playersQuoteKey, type CartLineInput } from "./quote";

// Server-side inputs for quoting a cart: the bookings behind players lines, and (live) the
// players price from Quinbook's cart calculate. Demo uses the room price table instead.

export async function resolveBookings(lines: CartLineInput[]): Promise<Record<string, BookingInfo | null>> {
  return Object.fromEntries(await Promise.all(bookingRefs(lines).map(async (r) => [r, await bookingByRef(r)] as const)));
}

export { parseLiveRef } from "./live-ref";
import { parseLiveRef } from "./live-ref";

export async function livePlayersQuote(ref: string, add: number): Promise<PlayersQuote> {
  const live = parseLiveRef(ref);
  if (!live) return { ok: false, reason: "unavailable", max: null, message: "Unknown booking" };
  try {
    const d = await calculateAddPlayers({ iOrder: live.iOrder, iOrderItem: live.iOrderItem, startMinutes: live.startMinutes, add });
    return { ok: true, currentCents: d.paidCents, newCents: d.newTotalCents, diffCents: d.deltaCents, max: d.max ?? d.newQty };
  } catch (e) {
    if (e instanceof PlayersError) {
      if (e.code === "ROOM_FULL") return { ok: false, reason: "over_max", max: e.max, message: e.message };
      if (e.code === "LIMITS_UNKNOWN") return { ok: false, reason: "unavailable", max: null, message: "Quinbook gaf geen maximum aantal spelers" };
      if (e.code === "MULTI_ITEM") return { ok: false, reason: "multi_item", max: null, message: e.message };
      // The booking's discount would be lost (T5): one fixed host line, nothing charged.
      if (e.code === "DISCOUNT_LOST") return { ok: false, reason: "blocked", max: null, message: e.message };
      if (e.code === "DISABLED") return { ok: false, reason: "unavailable", max: null, message: "Live prijs via Quinbook staat uit (ORDERS_ENABLED)" };
    }
    // Quinbook's own error text stays in the server log; the tablet gets a fixed sentence.
    console.error("players quote failed", e instanceof Error ? e.message.slice(0, 200) : "error");
    return { ok: false, reason: "unavailable", max: null, message: "Quinbook gaf geen prijs" };
  }
}

export async function playersQuotesFor(lines: CartLineInput[]): Promise<Record<string, PlayersQuote>> {
  if (serverEnv().dataMode === "demo") return {};
  const out: Record<string, PlayersQuote> = {};
  for (const l of lines) if (l.type === "players") out[playersQuoteKey(l.bookingRef, l.add)] = await livePlayersQuote(l.bookingRef, l.add);
  return out;
}
