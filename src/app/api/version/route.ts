import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

// GET /api/version: the live build, so an open tablet can tell it runs an old bundle (self-update,
// Rik 2026-12-16). Never cached. The same value the client bundle carries (next.config.ts).
export async function GET() {
  return NextResponse.json({ build: process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev" }, { headers: { "Cache-Control": "no-store, max-age=0" } });
}
