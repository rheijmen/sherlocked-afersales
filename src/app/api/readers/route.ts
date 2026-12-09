import { NextResponse } from "next/server";
import { pairedReaders, ReadersError } from "@/lib/readers";

export const dynamic = "force-dynamic";

// GET /api/readers: the paired SumUp Solo readers (id, name, status, model), for the tablet's
// one-time reader choice. Read-only.
export async function GET() {
  try {
    return NextResponse.json({ readers: await pairedReaders() }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const kind = e instanceof ReadersError ? e.kind : "unreachable";
    console.error("readers failed", { kind, message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: kind === "not_configured" ? "sumup_not_configured" : "sumup_unreachable" }, { status: 502 });
  }
}
