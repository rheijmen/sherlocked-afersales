import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { osHealth } from "@/lib/os-health";

export const dynamic = "force-dynamic";

// GET /api/os-health: read-only check of the OS database (tables, columns, privileges, host list
// setting). Behind the device gate like every API route. Never writes, never returns rows.
export async function GET() {
  const result = await osHealth();
  return NextResponse.json({ ...result, salesLogEnabled: serverEnv().osSalesLog }, { status: result.ok ? 200 : 503 });
}
