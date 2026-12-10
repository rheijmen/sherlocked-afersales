import { NextResponse } from "next/server";
import { getCatalogue } from "@/lib/catalogue/source";
import { serverEnv } from "@/lib/env";
import { bookingByRef } from "@/lib/guests";
import { livePlayersQuote } from "@/lib/order/pricing";
import { quotePlayers } from "@/lib/players";

export const dynamic = "force-dynamic";

// POST /api/players/quote { bookingRef, add } -> PlayersQuote
// Live: Quinbook cart calculate (new total - paid, floored at 0), like the booking portal.
// Demo: the room price table. The tablet never computes this price itself.
export async function POST(req: Request) {
  let b: { bookingRef?: string; add?: number };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  const ref = String(b.bookingRef ?? "");
  const add = Number(b.add);
  if (serverEnv().dataMode === "live") return NextResponse.json(await livePlayersQuote(ref, add));
  const booking = await bookingByRef(ref);
  if (!booking) return NextResponse.json({ ok: false, reason: "unavailable", max: null, message: "Boeking niet gevonden" });
  return NextResponse.json(quotePlayers((await getCatalogue()).roomPrices, booking, add));
}
