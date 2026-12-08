import { NextResponse } from "next/server";
import { HOSTS } from "@/config/app";

export const dynamic = "force-dynamic";

// POST /api/stock-reports { hostId, location, itemId, name, variant }
// A host reports that an item or size is sold out. STUB: where the report goes (OS, mail,
// Telegram) is still open; for now it is only written to the server log.
export async function POST(req: Request) {
  let b: { hostId?: string; location?: string; itemId?: number; name?: string; variant?: string | null };
  try {
    b = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (!b.name || !HOSTS.some((h) => h.id === b.hostId)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  console.info("stock report", { at: new Date().toISOString(), hostId: b.hostId, location: b.location, itemId: b.itemId, name: b.name, variant: b.variant ?? null });
  return NextResponse.json({ ok: true, delivered: false }, { status: 202 });
}
