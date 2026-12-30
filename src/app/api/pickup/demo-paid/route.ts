import { NextResponse } from "next/server";
import { markDemoPaid, pickupRefusal } from "@/lib/pickup-server";

export const dynamic = "force-dynamic";

// POST /api/pickup/demo-paid { iOrders }: DEMO ONLY. After the simulated card payment the demo card turns
// to "Betaald", as a real payment on the Quinbook order would. Refused outside demo mode.
export async function POST(req: Request) {
  const refused = pickupRefusal(req);
  if (refused) return refused;
  const body = (await req.json().catch(() => ({}))) as { iOrders?: unknown };
  const ids = Array.isArray(body.iOrders) ? body.iOrders.map(Number).filter((n) => Number.isInteger(n) && n > 0) : [];
  if (!markDemoPaid(ids)) return NextResponse.json({ error: "demo_only" }, { status: 403 });
  return NextResponse.json({ ok: true });
}
