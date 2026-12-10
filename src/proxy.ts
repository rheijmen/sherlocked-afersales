import { NextResponse, type NextRequest } from "next/server";
import { DEVICE_COOKIE, DEVICE_HEADER, DEVICE_READER_HEADER, encodeDeviceHeader, gateConfig, logGateProblems, verifyDevice } from "@/lib/device-gate";

// One central check in front of every /api/* route (Next.js 16 "proxy" file convention).
// Only enrolled iPads pass; POST /api/enrol is the one open route. Device identity is handed to
// route handlers in request headers that the proxy sets itself (incoming copies are dropped).

const OPEN = new Set(["/api/enrol"]);

export async function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(DEVICE_HEADER);
  headers.delete(DEVICE_READER_HEADER);

  const cfg = gateConfig(process.env);
  if (!cfg.enabled || OPEN.has(request.nextUrl.pathname)) return NextResponse.next({ request: { headers } });
  // Live without codes or secret: closed, never open by accident.
  if (cfg.misconfigured) {
    logGateProblems(cfg.problems);
    return NextResponse.json({ error: "device_gate_misconfigured" }, { status: 503 });
  }

  const device = await verifyDevice(request.cookies.get(DEVICE_COOKIE)?.value, cfg);
  if (!device) return NextResponse.json({ error: "device_not_enrolled" }, { status: 401 });

  headers.set(DEVICE_HEADER, encodeDeviceHeader(device.d));
  if (device.r) headers.set(DEVICE_READER_HEADER, device.r);
  return NextResponse.next({ request: { headers } });
}

export const config = { matcher: "/api/:path*" };
