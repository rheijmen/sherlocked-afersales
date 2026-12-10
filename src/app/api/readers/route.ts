import { NextResponse } from "next/server";
import { deviceFromHeaders } from "@/lib/device-gate";
import { usedByMap } from "@/lib/device-binding";
import { pairedReaders, readerStatus, ReadersError } from "@/lib/readers";

export const dynamic = "force-dynamic";

// GET /api/readers: the paired SumUp Solo readers for this iPad's reader choice. Read-only.
// Per reader: id, name, status, model, live status (online, battery) when SumUp gives it, and
// usedBy when another enrolled iPad already uses it.
export async function GET(req: Request) {
  try {
    const readers = await pairedReaders();
    const statuses = await Promise.all(readers.map((r) => readerStatus(r.id)));
    const usedBy = usedByMap(deviceFromHeaders(req.headers) ?? "", readers.map((r) => r.id));
    return NextResponse.json(
      { readers: readers.map((r, i) => ({ ...r, live: statuses[i], usedBy: usedBy[r.id] ?? null })) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    const kind = e instanceof ReadersError ? e.kind : "unreachable";
    console.error("readers failed", { kind, message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: kind === "not_configured" ? "sumup_not_configured" : "sumup_unreachable" }, { status: 502 });
  }
}
