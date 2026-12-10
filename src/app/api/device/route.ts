import { NextResponse } from "next/server";
import { deviceFromHeaders, DEVICE_READER_HEADER, gateConfig } from "@/lib/device-gate";
import { fixedReaders } from "@/lib/device-binding";

export const dynamic = "force-dynamic";

// GET /api/device: which enrolled iPad this is and its Solo (behind the gate like every route).
export async function GET(req: Request) {
  const gate = gateConfig(process.env).enabled;
  const device = deviceFromHeaders(req.headers);
  const fixed = device ? fixedReaders().get(device) : undefined;
  return NextResponse.json({ gate, device, readerId: fixed ?? req.headers.get(DEVICE_READER_HEADER), readerFixed: !!fixed });
}
