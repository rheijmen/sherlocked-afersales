import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { guestDataRefusal } from "@/lib/guest-access";
import { amsterdamDate } from "@/lib/l1nda";
import { readRounds } from "@/lib/quinbook/rounds";
import { ROUND_DAYS } from "@/lib/rounds/types";

export const dynamic = "force-dynamic";

// GET /api/rounds                  -> open slots with prices for today + 6 days
// GET /api/rounds?date=2027-01-20  -> one day ("Later")
// Read-only (Quinbook calendar and prices, L1nda roster). No guest data, but internal: same access check.
export async function GET(req: Request) {
  if (!serverEnv().route2Enabled) return NextResponse.json({ error: "route2_disabled" }, { status: 404 });
  const refused = guestDataRefusal(req);
  if (refused) return refused;
  const date = new URL(req.url).searchParams.get("date");
  if (date !== null && (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date)))) return NextResponse.json({ error: "bad_date" }, { status: 400 });
  try {
    const r = await readRounds(date ?? amsterdamDate(new Date()), date ? 1 : ROUND_DAYS);
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("rounds failed", e instanceof Error ? e.message.slice(0, 160) : "error");
    return NextResponse.json({ error: "rounds_unavailable" }, { status: 503 });
  }
}
