import { NextResponse } from "next/server";
import { guestButtons } from "@/lib/guests";

export const dynamic = "force-dynamic";

// GET /api/guests: masked guest buttons for the voucher recipient picker.
export async function GET() {
  const guests = await guestButtons();
  if (!guests) return NextResponse.json({ error: "not_implemented", guests: [] }, { status: 501 });
  return NextResponse.json({ guests }, { headers: { "Cache-Control": "no-store" } });
}
