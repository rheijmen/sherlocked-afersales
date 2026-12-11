import { NextResponse } from "next/server";
import { openPickups, pickupRefusal, pickupSince } from "@/lib/pickup-server";

export const dynamic = "force-dynamic";

// GET /api/pickup: open online orders to hand over at the desk (no prices). Behind PICKUP_ENABLED
// and the access check (guest names). See src/lib/pickup.ts.
export async function GET(req: Request) {
  const refused = pickupRefusal(req);
  if (refused) return refused;
  try {
    const { orders, store } = await openPickups();
    return NextResponse.json({ orders, store, since: pickupSince() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("pickup list failed", e instanceof Error ? e.message.slice(0, 120) : "error");
    return NextResponse.json({ error: "pickup_unavailable", orders: [] }, { status: 503 });
  }
}
