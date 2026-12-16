import { NextResponse } from "next/server";
import { ACCESS_HEADER, deviceFromHeaders, DEVICE_READER_HEADER, gateConfig } from "@/lib/device-gate";
import { fixedReaders } from "@/lib/device-binding";

export const dynamic = "force-dynamic";

// GET /api/device: which enrolled iPad this is and its Solo (behind the gate like every route).
export async function GET(req: Request) {
  const device = deviceFromHeaders(req.headers);
  // gate: the server holds this tablet's Solo (enrolled device). False for a tablet that got in by its
  // whitelisted IP address: it keeps its own choice, like with the gate off.
  const gate = gateConfig(process.env).enabled && !!device;
  const fixed = device ? fixedReaders().get(device) : undefined;
  return NextResponse.json({ gate, access: req.headers.get(ACCESS_HEADER) ?? (gateConfig(process.env).enabled ? null : "open"), device, readerId: fixed ?? req.headers.get(DEVICE_READER_HEADER), readerFixed: !!fixed });
}
