import { NextResponse } from "next/server";
import { deviceFromHeaders } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";
import { findHost } from "@/lib/hosts";
import { sumupClient } from "@/lib/payment/sumup";
import { pair } from "@/lib/sumup/pairing";

export const dynamic = "force-dynamic";

// POST /api/readers/pair { code, name, hostId }: pair a logged-out Solo (Settings > Solo > Nieuwe Solo
// koppelen). Same gate as every /api route (IP whitelist). Logged: who, when, which reader; never the
// pairing code or the API key. Demo: simulated, nothing is sent to SumUp.
export async function POST(req: Request) {
  const b = (await req.json().catch(() => ({}))) as { code?: unknown; name?: unknown; hostId?: unknown };
  const host = await findHost(b.hostId).catch(() => null);
  if (!host) return NextResponse.json({ error: "unknown_host" }, { status: 400 });
  const demo = serverEnv().dataMode === "demo" && !process.env.SUMUP_MERCHANT_CODE;
  const r = await pair(String(b.code ?? ""), String(b.name ?? ""), {
    createReader: demo ? async (_c, name) => ({ id: `demo-${Date.now()}`, name, status: "paired" }) : (code, name) => sumupClient().createReader(code, name),
  });
  if (!r.ok) {
    if (r.error === "unreachable") console.error("reader pair failed", { hostId: host.id, at: new Date().toISOString() });
    return NextResponse.json({ error: r.error }, { status: r.error === "bad_code" || r.error === "bad_name" ? 400 : r.error === "unreachable" ? 502 : 422 });
  }
  console.info("reader paired", { readerId: r.reader.id, name: r.reader.name, hostId: host.id, device: deviceFromHeaders(req.headers), at: new Date().toISOString(), simulated: demo });
  return NextResponse.json({ ok: true, reader: r.reader, simulated: demo });
}
