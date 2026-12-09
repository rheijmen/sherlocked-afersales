import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { getHosts } from "@/lib/hosts";

export const dynamic = "force-dynamic";

// GET /api/config: non-secret runtime config for the tablet.
export async function GET() {
  const env = serverEnv();
  return NextResponse.json({
    hosts: await getHosts(),
    defaultLocation: env.defaultLocation,
    dataMode: env.dataMode,
    ordersEnabled: env.ordersEnabled,
    scanEnabled: env.scanEnabled,
  });
}
