import { NextResponse } from "next/server";
import { guestDataRefusal } from "@/lib/guest-access";
import { guestButtons } from "@/lib/guests";

export const dynamic = "force-dynamic";

// GET /api/guests: today's guests for the voucher recipient picker (short name, masked email, room,
// start, group size). Real guest data: only behind the access check (guestDataRefusal).
export async function GET(req: Request) {
  const refused = guestDataRefusal(req);
  if (refused) return refused;
  try {
    const guests = await guestButtons();
    if (!guests) return NextResponse.json({ error: "not_implemented", guests: [] }, { status: 501 });
    return NextResponse.json({ guests }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    // Status only: never guest data in logs.
    console.error("guests failed", e instanceof Error ? e.message.replace(/\S+@\S+/g, "<email>").slice(0, 120) : "error");
    return NextResponse.json({ error: "guests_unavailable", guests: [] }, { status: 503 });
  }
}
