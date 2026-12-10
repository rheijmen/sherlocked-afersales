import { NextResponse } from "next/server";
import { findHost } from "@/lib/hosts";
import { getCatalogue } from "@/lib/catalogue/source";
import { serverEnv } from "@/lib/env";
import { bookingByRef } from "@/lib/guests";
import { parseLiveRef } from "@/lib/order/pricing";
import { quotePlayers } from "@/lib/players";
import { commitPlayersNoPayment } from "@/lib/quinbook/players";
import { PlayersError } from "@/lib/quinbook/players-pure";

export const dynamic = "force-dynamic";

// POST /api/players/commit { hostId, location, bookingRef, add }
// "Geen bijbetaling": a players change whose price difference is EUR 0 skips the card reader.
// Demo: simulated. Live: behind ORDERS_ENABLED, and refused until the quinbook stream's TEST run.
export async function POST(req: Request) {
  let b: { hostId?: string; location?: string; bookingRef?: string; add?: number };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  let host;
  try {
    host = await findHost(b.hostId);
  } catch {
    return NextResponse.json({ error: "hosts_unavailable" }, { status: 503 });
  }
  const add = Number(b.add);
  const ref = String(b.bookingRef ?? "");
  if (!host || !Number.isInteger(add) || add < 1) return NextResponse.json({ error: "bad_request" }, { status: 400 });

  const env = serverEnv();
  if (env.dataMode === "demo") {
    const booking = await bookingByRef(ref);
    const q = booking ? quotePlayers((await getCatalogue()).roomPrices, booking, add) : null;
    if (!q?.ok || q.diffCents !== 0) return NextResponse.json({ ok: false, error: "not_free" }, { status: 422 });
    console.info("players change without payment (demo)", { hostId: host.id, location: b.location, bookingRef: ref, add });
    return NextResponse.json({ ok: true, simulated: true });
  }
  if (!env.ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  const live = parseLiveRef(ref);
  if (!live) return NextResponse.json({ error: "unknown_booking" }, { status: 404 });
  try {
    await commitPlayersNoPayment({ ...live, add, hostId: host.id, location: String(b.location ?? "") });
    return NextResponse.json({ ok: true });
  } catch (e) {
    const code = e instanceof PlayersError ? e.code : "QUINBOOK";
    return NextResponse.json({ ok: false, error: code, message: e instanceof Error ? e.message : String(e) }, { status: code === "DISABLED" ? 503 : 422 });
  }
}
