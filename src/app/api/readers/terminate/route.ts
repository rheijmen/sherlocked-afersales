import { NextResponse } from "next/server";
import { deviceFromHeaders, DEVICE_READER_HEADER } from "@/lib/device-gate";
import { fixedReaders } from "@/lib/device-binding";
import { terminateReader } from "@/lib/payment/sumup";
import { isPairedReader } from "@/lib/readers";

export const dynamic = "force-dynamic";

// POST /api/readers/terminate { readerId }: stop the checkout that is still open on this tablet's Solo
// (READER_BUSY on a new payment). The reader is resolved as for a sale: an enrolled iPad's binding
// wins; a whitelisted tablet's choice is checked against the paired readers.
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as { readerId?: unknown };
  const device = deviceFromHeaders(req.headers);
  const readerId = (device && fixedReaders().get(device)) || req.headers.get(DEVICE_READER_HEADER) || (typeof body.readerId === "string" ? body.readerId : "");
  if (!readerId) return NextResponse.json({ error: "reader_required" }, { status: 400 });
  if (!(await isPairedReader(readerId).catch(() => false))) return NextResponse.json({ error: "unknown_reader" }, { status: 400 });
  try {
    if (!(await terminateReader(readerId))) return NextResponse.json({ error: "not_terminated" }, { status: 409 });
    return NextResponse.json({ ok: true });
  } catch (e) {
    console.error("reader terminate failed", e instanceof Error ? e.message.slice(0, 160) : "error");
    return NextResponse.json({ error: "terminate_failed" }, { status: 502 });
  }
}
