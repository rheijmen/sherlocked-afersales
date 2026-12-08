import { NextResponse } from "next/server";
import { bookingByEmail, bookings } from "@/lib/guests";

export const dynamic = "force-dynamic";

// GET /api/bookings              -> bookings around now (masked), for the Players flow
// GET /api/bookings?email=a@b.nl -> { booking } for today on that email (masked), or { booking: null }
// MOCKED: demo data only; live answers 501 until the quinbook stream has the booking read.
export async function GET(req: Request) {
  const email = new URL(req.url).searchParams.get("email");
  if (email) {
    const b = await bookingByEmail(email);
    return NextResponse.json({ booking: b }, { headers: { "Cache-Control": "no-store" } });
  }
  const list = await bookings();
  if (!list) return NextResponse.json({ error: "not_implemented", bookings: [] }, { status: 501 });
  return NextResponse.json({ bookings: list }, { headers: { "Cache-Control": "no-store" } });
}
