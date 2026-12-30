import { NextResponse } from "next/server";
import { deviceFromHeaders } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";
import { findHost } from "@/lib/hosts";
import { sumupClient } from "@/lib/payment/sumup";
import { askReaderStatus, isPairedReader, readerStatus, ReadersError } from "@/lib/readers";
import { unpair } from "@/lib/sumup/pairing";

export const dynamic = "force-dynamic";

// GET /api/readers/{id}: live status of ONE Solo (this iPad's), for the rail lamp and the Solo modal.
// One SumUp call (reader status). Only when SumUp gives no status is the paired list read (a second
// call) to tell "no longer paired" from "no status" (older firmware). Read-only, no guest data.
// ?ask=1 (a Solo screen was opened): an old reading first contacts the Solo itself (askReaderStatus).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  try {
    const ask = new URL(req.url).searchParams.get("ask") === "1";
    const live = ask ? await askReaderStatus(id) : await readerStatus(id);
    if (live) return NextResponse.json({ live, unpaired: false }, { headers: { "Cache-Control": "no-store" } });
    const paired = await isPairedReader(id);
    return NextResponse.json({ live: null, unpaired: !paired }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const kind = e instanceof ReadersError ? e.kind : "unreachable";
    console.error("reader status failed", { kind, message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: kind === "not_configured" ? "sumup_not_configured" : "sumup_unreachable" }, { status: 502 });
  }
}

// DELETE /api/readers/{id} { hostId }: unpair a Solo (Settings > Solo > Ontkoppelen). Refused while
// the Solo shows a payment (WAITING_FOR_CARD, ...). Same gate as every /api route. Logged: who, when,
// which reader. The Solo itself still needs Connections > API > Disconnect. Demo: simulated.
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const b = (await req.json().catch(() => ({}))) as { hostId?: unknown };
  const host = await findHost(b.hostId).catch(() => null);
  if (!host) return NextResponse.json({ error: "unknown_host" }, { status: 400 });
  if (!(await isPairedReader(id).catch(() => false))) return NextResponse.json({ error: "not_found" }, { status: 404 });
  const demo = serverEnv().dataMode === "demo" && !process.env.SUMUP_MERCHANT_CODE;
  const r = await unpair(id, {
    readerState: async (rid) => (await readerStatus(rid))?.state ?? null,
    deleteReader: demo ? async () => {} : (rid) => sumupClient().deleteReader(rid),
  });
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === "checkout_open" ? 409 : r.error === "not_found" ? 404 : 502 });
  console.info("reader unpaired", { readerId: id, hostId: host.id, device: deviceFromHeaders(req.headers), at: new Date().toISOString(), simulated: demo });
  return NextResponse.json({ ok: true, simulated: demo });
}
