import { NextResponse, type NextRequest } from "next/server";
import { ACCESS_HEADER, DEVICE_COOKIE, DEVICE_HEADER, DEVICE_READER_HEADER, encodeDeviceHeader, gateConfig, logGateProblems, verifyDevice } from "@/lib/device-gate";
import { clientIp, isIpAllowed, loadAllowlist } from "@/lib/ip-allowlist";
import { readOsIpWhitelist } from "@/lib/ip-allowlist-os";
import { csrfRefusal } from "@/lib/csrf";
import { isCronRequest } from "@/lib/cron-auth";
import { isOsStatusRequest } from "@/lib/os-status-path";

// One central check in front of every /api/* route (Next.js 16 "proxy" file convention).
// Same shape as the host cockpit (Rik, 2026-12-10):
//   1. a device with a valid signed cookie passes (the admin route: a code, once);
//   2. a request from a whitelisted IP address passes without a code;
//   3. anything else gets 401. POST /api/enrol is the one open route; GET /api/readers/status (OS, own
//      secret header) and GET /api/cron/rounds (Vercel's schedule, CRON_SECRET) skip the device and IP checks.
// Before all of that, a write (non-GET) must be same-origin JSON (src/lib/csrf.ts).
// Identity is handed to route handlers in request headers that the proxy sets itself (incoming
// copies are dropped).

const OPEN = new Set(["/api/enrol"]);

export async function proxy(request: NextRequest) {
  const headers = new Headers(request.headers);
  headers.delete(DEVICE_HEADER);
  headers.delete(DEVICE_READER_HEADER);
  headers.delete(ACCESS_HEADER);

  // Writes only from this site, as JSON (also for /api/enrol), before any other check.
  const csrf = csrfRefusal(request.method, request.headers);
  if (csrf) return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const cfg = gateConfig(process.env);
  if (!cfg.enabled || OPEN.has(request.nextUrl.pathname)) return NextResponse.next({ request: { headers } });
  // OS reads the Solo status server to server (Rik, 2026-12-30): exactly GET /api/readers/status skips
  // the device and IP checks; the route itself demands the x-os-secret header.
  if (isOsStatusRequest(request.method, request.nextUrl.pathname)) return NextResponse.next({ request: { headers } });

  // Vercel's schedule has no fixed address: exactly GET /api/cron/rounds; the route demands CRON_SECRET.
  if (isCronRequest(request.method, request.nextUrl.pathname)) return NextResponse.next({ request: { headers } });

  // The cookie goes first: an enrolled device keeps its name and its bound Solo, also at the Beurs.
  if (!cfg.misconfigured) {
    const device = await verifyDevice(request.cookies.get(DEVICE_COOKIE)?.value, cfg);
    if (device) {
      headers.set(ACCESS_HEADER, "device");
      headers.set(DEVICE_HEADER, encodeDeviceHeader(device.d));
      if (device.r) headers.set(DEVICE_READER_HEADER, device.r);
      return NextResponse.next({ request: { headers } });
    }
  }

  const allow = await loadAllowlist(readOsIpWhitelist, process.env);
  const ip = clientIp(request.headers);
  if (isIpAllowed(ip, allow.ips)) {
    headers.set(ACCESS_HEADER, "ip");
    return NextResponse.next({ request: { headers } });
  }

  if (cfg.misconfigured) {
    logGateProblems(cfg.problems);
    // No whitelist and no usable codes: closed, never open by accident.
    if (!allow.ips.length) return NextResponse.json({ error: "device_gate_misconfigured", reason: "list_unavailable", ...ownIp(ip) }, { status: 503 });
  }
  // No hint about the admin route in the body (security review 2026-12-15). The caller's OWN address is
  // back for ip_not_allowed (Rik, 2026-12-20): the blocked screen shows it, so an admin can copy it into
  // OS Beurs Settings. Nothing else: no list contents. Also in the server log.
  if (allow.ips.length) {
    console.info("gate refused", { ip, path: request.nextUrl.pathname });
    return NextResponse.json({ error: "device_not_enrolled", reason: "ip_not_allowed", ...ownIp(ip) }, { status: 401 });
  }
  return NextResponse.json({ error: "device_not_enrolled", reason: "no_code" }, { status: 401 });
}

/** The caller's own address as the server sees it, only when there is a valid one. */
const ownIp = (ip: string | null) => (ip ? { ip } : {});

export const config = { matcher: "/api/:path*" };
