import { NextResponse } from "next/server";
import { getCatalogue, LiveMisconfiguredError } from "@/lib/catalogue/source";
import { QuinbookError } from "@/lib/quinbook/client";

export const dynamic = "force-dynamic";

// GET /api/catalogue: product catalogue for the tablet (demo or live Quinbook, read-only).
export async function GET() {
  try {
    return NextResponse.json(await getCatalogue(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof LiveMisconfiguredError) return NextResponse.json({ error: "live_misconfigured" }, { status: 503 });
    const status = e instanceof QuinbookError ? e.status : 0;
    const requestId = e instanceof QuinbookError ? e.requestId : null;
    // "auth": Quinbook refused the login (wrong id/secret); "stock": anything else (network, stock read).
    // No secret or token is ever part of the response.
    const stage = e instanceof QuinbookError && e.stage === "auth" ? "auth" : "stock";
    console.error("catalogue failed", { stage, status, requestId, message: e instanceof Error ? e.message : String(e) });
    return NextResponse.json({ error: "catalogue_unavailable", stage, upstreamStatus: status, requestId }, { status: 502 });
  }
}
