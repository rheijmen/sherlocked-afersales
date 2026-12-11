import { NextResponse } from "next/server";
import { guestDataRefusal } from "@/lib/guest-access";
import { bookingByEmail, bookings } from "@/lib/guests";

export const dynamic = "force-dynamic";

// GET /api/bookings              -> bookings around now (masked), for the Players flow
// GET /api/bookings?email=a@b.nl -> { booking } for today on that email (masked), or { booking: null }
// Live: today's bookings from Quinbook. Real guest data: only behind the access check.
export async function GET(req: Request) {
  const refused = guestDataRefusal(req);
  if (refused) return refused;
  try {
    const email = new URL(req.url).searchParams.get("email");
    if (email) {
      const b = await bookingByEmail(email);
      return NextResponse.json({ booking: b }, { headers: { "Cache-Control": "no-store" } });
    }
    const list = await bookings();
    if (!list) return NextResponse.json({ error: "not_implemented", bookings: [] }, { status: 501 });
    return NextResponse.json({ bookings: list }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    console.error("bookings failed", e instanceof Error ? e.message.replace(/\S+@\S+/g, "<email>").slice(0, 120) : "error");
    return NextResponse.json({ error: "bookings_unavailable", bookings: [] }, { status: 503 });
  }
}
