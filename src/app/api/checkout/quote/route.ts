import { NextResponse } from "next/server";
import { HOSTS } from "@/config/app";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { sanitizeLines } from "@/lib/order/lines";
import { playersQuotesFor, resolveBookings } from "@/lib/order/pricing";
import { quoteCart } from "@/lib/order/quote";

export const dynamic = "force-dynamic";

// POST /api/checkout/quote { hostId, lines: [{ itemId, qty, priceCents } | { type: "players", bookingRef, add, priceCents }] }
// Read-only: re-checks price and stock against a fresh Quinbook read right before payment.
export async function POST(req: Request) {
  let body: { hostId?: string; lines?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (!Array.isArray(body.lines)) return NextResponse.json({ error: "lines_required" }, { status: 400 });
  const lines = sanitizeLines(body.lines);
  const host = HOSTS.find((h) => h.id === body.hostId) ?? null;
  try {
    const [catalogue, bookings, playersQuotes] = await Promise.all([getFreshCatalogue(), resolveBookings(lines), playersQuotesFor(lines)]);
    return NextResponse.json(quoteCart(catalogue, lines, host, bookings, playersQuotes));
  } catch (e) {
    console.error("quote failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "catalogue_unavailable" }, { status: 502 });
  }
}
