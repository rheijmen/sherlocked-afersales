import { NextResponse } from "next/server";
import { cronAllowed } from "@/lib/cron-auth";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

// GET /api/cron/rounds (vercel.json, every 5 minutes): rounds that were booked in Quinbook but never
// finished on the tablet. Paid ones are completed, unpaid ones cancelled so the slot opens again.
// Runs on ORDERS_ENABLED, not on ROUTE2_ENABLED: after switching route 2 off, open rounds still get cleaned up.
export async function GET(req: Request) {
  if (!(await cronAllowed(req.headers.get("authorization"), process.env.CRON_SECRET))) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!serverEnv().ordersEnabled) return NextResponse.json({ ok: true, skipped: "orders_disabled" });
  try {
    const result = await saleService.sweepRounds();
    if (result.seen) console.info("round sweep", result);
    return NextResponse.json({ ok: true, ...result });
  } catch (e) {
    console.error("round sweep failed", e instanceof Error ? e.message.slice(0, 200) : "error");
    return NextResponse.json({ error: "sweep_failed" }, { status: 500 });
  }
}
