import { NextResponse } from "next/server";
import { getCatalogue } from "@/lib/catalogue/source";
import { serverEnv } from "@/lib/env";
import { livePlayersQuote } from "@/lib/order/pricing";
import { guardPlayers } from "@/lib/order/players-guard";
import { quotePlayers } from "@/lib/players";

export const dynamic = "force-dynamic";

// POST /api/players/quote { hostId, bookingRef, add } -> PlayersQuote
// Only for a known host and a booking on today's list (guardPlayers); any other ref is refused
// before Quinbook is called, so no amounts of other orders leak.
// Live: Quinbook cart calculate (new total - paid, floored at 0), like the booking portal.
// Demo: the room price table. The tablet never computes this price itself.
export async function POST(req: Request) {
  let b: { hostId?: unknown; bookingRef?: unknown; add?: unknown };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const g = await guardPlayers(b);
  if (!g.ok) return NextResponse.json({ ok: false, reason: "unavailable", max: null, message: "Boeking niet gevonden", error: g.error }, { status: g.status });
  if (serverEnv().dataMode === "live") return NextResponse.json(await livePlayersQuote(g.booking.ref, g.add));
  return NextResponse.json(quotePlayers((await getCatalogue()).roomPrices, g.booking, g.add));
}
