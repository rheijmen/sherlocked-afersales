import { NextResponse } from "next/server";
import { HOSTS } from "@/config/app";
import { serverEnv } from "@/lib/env";

export const dynamic = "force-dynamic";

// GET /api/config: non-secret runtime config for the tablet.
export async function GET() {
  const env = serverEnv();
  return NextResponse.json({
    hosts: HOSTS,
    defaultLocation: env.defaultLocation,
    dataMode: env.dataMode,
    misconfigured: env.misconfigured,
    ordersEnabled: env.ordersEnabled,
    scanEnabled: env.scanEnabled,
  });
}
