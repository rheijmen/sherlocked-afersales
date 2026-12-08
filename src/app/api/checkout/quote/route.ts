import { NextResponse } from "next/server";
import { HOSTS } from "@/config/app";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { quoteCart, type CartLineInput } from "@/lib/order/quote";

export const dynamic = "force-dynamic";

// POST /api/checkout/quote { hostId, lines: [{ itemId, qty, priceCents }] }
// Read-only: re-checks price and stock against a fresh Quinbook read right before payment.
export async function POST(req: Request) {
  let body: { hostId?: string; lines?: CartLineInput[] };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (!Array.isArray(body.lines)) return NextResponse.json({ error: "lines_required" }, { status: 400 });
  const lines = body.lines.map((l) => ({ itemId: Number(l.itemId), qty: Number(l.qty), priceCents: Number(l.priceCents) }));
  const host = HOSTS.find((h) => h.id === body.hostId) ?? null;
  try {
    return NextResponse.json(quoteCart(await getFreshCatalogue(), lines, host));
  } catch (e) {
    console.error("quote failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "catalogue_unavailable" }, { status: 502 });
  }
}
