import { NextResponse } from "next/server";
import { deviceFromHeaders } from "@/lib/device-gate";
import { findHost } from "@/lib/hosts";
import { MAX_LINES } from "@/lib/order/lines";
import { collect, pickupRefusal } from "@/lib/pickup-server";

export const dynamic = "force-dynamic";

// POST /api/pickup/collect { collectId, iOrder, hostId, lines: [{ iOrderItem, qty }] }
// Records the handover in Sherlocked OS (never touches stock). Idempotent per collectId.
export async function POST(req: Request) {
  const refused = pickupRefusal(req);
  if (refused) return refused;
  const b = (await req.json().catch(() => ({}))) as { collectId?: unknown; iOrder?: unknown; hostId?: unknown; lines?: unknown };
  const host = await findHost(b.hostId).catch(() => null);
  if (!host) return NextResponse.json({ error: "unknown_host" }, { status: 400 });
  const lines = Array.isArray(b.lines) ? b.lines.map((l) => ({ iOrderItem: Number((l as { iOrderItem?: unknown }).iOrderItem), qty: Number((l as { qty?: unknown }).qty) })) : [];
  if (typeof b.collectId !== "string" || !/^[0-9a-f-]{36}$/.test(b.collectId) || !Number.isInteger(Number(b.iOrder)) || !lines.length || lines.length > MAX_LINES)
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const r = await collect({ collectId: b.collectId, iOrder: Number(b.iOrder), lines, hostId: host.id, hostName: host.name, device: deviceFromHeaders(req.headers) });
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.status });
    return NextResponse.json(r);
  } catch (e) {
    console.error("pickup collect failed", e instanceof Error ? e.message.slice(0, 120) : "error");
    return NextResponse.json({ error: "pickup_failed" }, { status: 502 });
  }
}
