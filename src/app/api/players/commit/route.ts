import { NextResponse } from "next/server";
import { parseLocation } from "@/config/app";
import { getCatalogue } from "@/lib/catalogue/source";
import { serverEnv } from "@/lib/env";
import { parseLiveRef } from "@/lib/order/pricing";
import { guardPlayers } from "@/lib/order/players-guard";
import { quotePlayers } from "@/lib/players";
import { commitPlayersNoPayment } from "@/lib/quinbook/players";
import { PlayersError } from "@/lib/quinbook/players-pure";

export const dynamic = "force-dynamic";

// POST /api/players/commit { hostId, location, bookingRef, add }
// Only for a known host and a booking on today's list (guardPlayers).
// "Geen bijbetaling": a players change whose price difference is EUR 0 skips the card reader.
// Demo: simulated. Live: behind ORDERS_ENABLED, and refused until the quinbook stream's TEST run.
export async function POST(req: Request) {
  let b: { hostId?: unknown; location?: string; bookingRef?: unknown; add?: unknown };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  // Only a known host, only a booking on today's list (security review 2026-12-15).
  const g = await guardPlayers(b);
  if (!g.ok) return NextResponse.json({ error: g.error }, { status: g.status });
  const { booking, add, hostId } = g;
  const location = parseLocation(b.location);
  if (!location) return NextResponse.json({ error: "bad_location" }, { status: 400 });
  const ref = booking.ref;

  const env = serverEnv();
  if (env.dataMode === "demo") {
    const q = quotePlayers((await getCatalogue()).roomPrices, booking, add);
    if (!q?.ok || q.diffCents !== 0) return NextResponse.json({ ok: false, error: "not_free" }, { status: 422 });
    console.info("players change without payment (demo)", { hostId, location, bookingRef: ref, add });
    return NextResponse.json({ ok: true, simulated: true });
  }
  if (!env.ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  const live = parseLiveRef(ref);
  if (!live) return NextResponse.json({ error: "unknown_booking" }, { status: 404 });
  try {
    await commitPlayersNoPayment({ ...live, add, hostId, location });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const code = e instanceof PlayersError ? e.code : "QUINBOOK";
    console.error("players commit failed", { code, message: e instanceof Error ? e.message.slice(0, 200) : "error" });
    return NextResponse.json({ ok: false, error: code }, { status: code === "DISABLED" ? 503 : 422 });
  }
}
