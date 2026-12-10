import { NextResponse } from "next/server";
import { ACCESS_HEADER, gateConfig } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";

/**
 * Real guest data (names, masked emails) only for requests that passed the access check: a
 * whitelisted IP address or an enrolled device. The proxy sets ACCESS_HEADER itself and drops any
 * incoming copy. With the gate off (DEVICE_GATE=off) live guest data is never served. Demo data is
 * fake and stays available. Returns a refusal response, or null when the request may proceed.
 */
export function guestDataRefusal(req: Request, env: Record<string, string | undefined> = process.env): NextResponse | null {
  if (serverEnv().dataMode === "demo") return null;
  if (!gateConfig(env).enabled)
    return NextResponse.json({ error: "guest_data_locked", reason: "access_check_off" }, { status: 503 });
  const access = req.headers.get(ACCESS_HEADER);
  if (access !== "ip" && access !== "device") return NextResponse.json({ error: "guest_data_locked", reason: "not_allowed" }, { status: 401 });
  return null;
}
