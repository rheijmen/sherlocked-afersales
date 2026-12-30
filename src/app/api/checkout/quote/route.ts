import { NextResponse } from "next/server";
import { findHost } from "@/lib/hosts";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { serverEnv } from "@/lib/env";
import { lineLimitProblem, sanitizeLines } from "@/lib/order/lines";
import { playersQuotesFor, resolveBookings } from "@/lib/order/pricing";
import { lineKey, pickupOrderIds, quoteCart, type QuoteProblem } from "@/lib/order/quote";
import { pickupPayEnabled, pickupPayInfos } from "@/lib/pickup-server";
import { quoteWithTip } from "@/lib/order/tip";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";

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
  const limit = lineLimitProblem(body.lines);
  if (limit) return NextResponse.json({ error: limit }, { status: 400 });
  let lines = sanitizeLines(body.lines);
  // Live with PLAYERS_ENABLED off, players lines cannot be booked: refuse them before pricing (no Quinbook calls).
  // The tablet drops a line with players_unavailable. Demo keeps the price table for walkthroughs.
  const refused: QuoteProblem[] = [];
  if (serverEnv().dataMode === "live" && quinbookOrderBooker.playersBookable === false) {
    for (const l of lines) if (l.type === "players") refused.push({ key: lineKey(l), reason: "players_unavailable", message: "Spelers toevoegen kan nog niet via de app" });
    lines = lines.filter((l) => l.type !== "players");
  }
  try {
    const host = await findHost(body.hostId);
    const ids = pickupOrderIds(lines);
    const [catalogue, bookings, playersQuotes, pickupOrders] = await Promise.all([getFreshCatalogue(), resolveBookings(lines), playersQuotesFor(lines), ids.length ? pickupPayInfos(ids) : {}]);
    const quote = quoteWithTip(lines, (rest) => quoteCart(catalogue, rest, host, bookings, playersQuotes, pickupOrders, pickupPayEnabled()), { enabled: serverEnv().tipsEnabled, host });
    return NextResponse.json(refused.length ? { ...quote, ok: false, problems: [...refused, ...quote.problems] } : quote);
  } catch (e) {
    console.error("quote failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "catalogue_unavailable" }, { status: 502 });
  }
}
