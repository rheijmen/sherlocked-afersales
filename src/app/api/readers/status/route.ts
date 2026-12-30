import { NextResponse } from "next/server";
import { osStatus } from "@/lib/os-status";
import { pairedReaders, readReaderStatus } from "@/lib/readers";

export const dynamic = "force-dynamic";

// GET /api/readers/status: every paired Solo's light, reason and raw SumUp values, for OS (server to
// server). Header x-os-secret must equal env OS_STATUS_SECRET (constant time); not set = 404 (off),
// wrong or missing = 401. The proxy lets exactly this path through the IP whitelist, GET only.
// Never calls SumUp's settings endpoint. Cached 30 s per server instance; the response is no-store.
export async function GET(req: Request) {
  const r = await osStatus(req.headers.get("x-os-secret"), { pairedReaders: (o) => pairedReaders(o), readReaderStatus: (id, o) => readReaderStatus(id, o) });
  return NextResponse.json(r.body, { status: r.status, headers: { "Cache-Control": "no-store" } });
}
