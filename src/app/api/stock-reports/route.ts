import { NextResponse } from "next/server";
import { parseLocation } from "@/config/app";
import { findHost } from "@/lib/hosts";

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
  let host;
  try {
    host = await findHost(b.hostId);
  } catch {
    return NextResponse.json({ error: "hosts_unavailable" }, { status: 503 });
  }
  const location = parseLocation(b.location);
  if (!b.name || !host || !location) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const text = (v: unknown, n: number) => (typeof v === "string" ? v.slice(0, n) : null);
  console.info("stock report", { at: new Date().toISOString(), hostId: host.id, location, itemId: Number(b.itemId) || null, name: text(b.name, 80), variant: text(b.variant, 40) });
  return NextResponse.json({ ok: true, delivered: false }, { status: 202 });
}
