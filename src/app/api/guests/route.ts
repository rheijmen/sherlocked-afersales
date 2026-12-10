import { after, NextResponse } from "next/server";
import { guestDataRefusal } from "@/lib/guest-access";
import { guestButtons } from "@/lib/guests";
import { lastTiming } from "@/lib/quinbook/bookings";

export const dynamic = "force-dynamic";

// GET /api/guests: today's guests for the voucher recipient picker (short name, masked email, room,
// start, group size). Real guest data: only behind the access check (guestDataRefusal). Server
// cache with stale-while-revalidate; Server-Timing shows where the time went (no guest data).
export async function GET(req: Request) {
  const refused = guestDataRefusal(req);
  if (refused) return refused;
  const t0 = Date.now();
  try {
    const r = await guestButtons((work) => after(work));
    if (!r) return NextResponse.json({ error: "not_implemented", guests: [] }, { status: 501 });
    const ms = Date.now() - t0;
    const timing = [`total;dur=${ms}`, `source;desc="${r.source}"`, ...(lastTiming ? [`quinbook;dur=${lastTiming.listMs};desc="${lastTiming.pages}p ${lastTiming.rows}rows"`] : [])].join(", ");
    console.info(`guests timing ${JSON.stringify({ ms, source: r.source, ...(r.source === "load" ? lastTiming : {}) })}`);
    return NextResponse.json({ guests: r.guests }, { headers: { "Cache-Control": "no-store", "Server-Timing": timing } });
  } catch (e) {
    // Status only: never guest data in logs.
    console.error("guests failed", e instanceof Error ? e.message.replace(/\S+@\S+/g, "<email>").slice(0, 120) : "error");
    return NextResponse.json({ error: "guests_unavailable", guests: [] }, { status: 503 });
  }
}
