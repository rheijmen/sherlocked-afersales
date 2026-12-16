import { NextResponse } from "next/server";
import { deviceFromHeaders } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";
import { findHost } from "@/lib/hosts";
import { sumupClient } from "@/lib/payment/sumup";
import { isPairedReader, readerStatus } from "@/lib/readers";
import { unpair } from "@/lib/sumup/pairing";

export const dynamic = "force-dynamic";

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
