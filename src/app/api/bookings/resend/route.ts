import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { guestDataRefusal } from "@/lib/guest-access";
import { guardPlayers } from "@/lib/order/players-guard";
import { quinbookWrite } from "@/lib/quinbook/client";
import { resendConfirmation } from "@/lib/resend-confirmation";

export const dynamic = "force-dynamic";

const sentAt = new Map<string, number>();

// POST /api/bookings/resend { hostId, bookingRef }: Quinbook mails the booker the confirmation again.
export async function POST(req: Request) {
  const refused = guestDataRefusal(req);
  if (refused) return refused;
  const b = (await req.json().catch(() => null)) as { hostId?: unknown; bookingRef?: unknown } | null;
  if (!b || typeof b !== "object") return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  const env = serverEnv();
  const r = await resendConfirmation(b, {
    guard: guardPlayers,
    demo: env.dataMode === "demo",
    ordersEnabled: env.ordersEnabled,
    send: (iOrder) => quinbookWrite("POST", `/v2/order/${iOrder}/resend-confirmation`),
    sentAt,
    now: Date.now,
    log: (event, data) => console.info(event, data),
  });
  return NextResponse.json(r.body, { status: r.status });
}
