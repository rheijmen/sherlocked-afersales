import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { hostDirectory, L1ndaError } from "@/lib/hosts";
import { idleMinutes } from "@/lib/idle";

export const dynamic = "force-dynamic";

// GET /api/config: non-secret runtime config for the tablet. Hosts carry id + name only
// (live: from L1nda; no emails, phones or other personal data).
export async function GET(req: Request) {
  const env = serverEnv();
  const loc = new URL(req.url).searchParams.get("location");
  const location = loc === "alchemist" || loc === "beurs" ? loc : env.defaultLocation;
  let hosts: Awaited<ReturnType<typeof hostDirectory>> = [];
  let hostsError: "l1nda_missing_key" | "l1nda_auth" | "l1nda_unreachable" | null = null;
  try {
    hosts = await hostDirectory(location);
  } catch (e) {
    const kind = e instanceof L1ndaError ? e.kind : "unreachable";
    hostsError = kind === "missing_key" ? "l1nda_missing_key" : kind === "auth" ? "l1nda_auth" : "l1nda_unreachable";
    console.error("hosts failed", { kind, message: e instanceof Error ? e.message : String(e) });
  }
  return NextResponse.json({
    hosts,
    hostsError,
    defaultLocation: env.defaultLocation,
    // The location this host list is for (the iPad's ?location, else the server default).
    location,
    dataMode: env.dataMode,
    misconfigured: env.misconfigured,
    ordersEnabled: env.ordersEnabled,
    pickup: /^(1|true|on|yes)$/i.test((process.env.PICKUP_ENABLED ?? "").trim()),
    // Open Pickup amounts can go in the cart (needs ordering on and the OS release with pickup rows).
    // In demo the cart route is simulated end to end (no Quinbook, no OS), so it can be shown.
    pickupPay: (env.ordersEnabled || env.dataMode === "demo") && /^(1|true|on|yes)$/i.test((process.env.PICKUP_PAY_ENABLED ?? "").trim()),
    // Testbetaling EUR 1.00 (refunded): only offered when the server allows it; the route re-checks everything.
    // Tips ("Fooi"): the rail entry shows only with TIPS_ENABLED (needs OS aftersales_sales.tip_cents).
    tips: env.tipsEnabled,
    // "Factuur mailen naar..." in the cart (INVOICE_EMAIL_ENABLED).
    invoiceEmail: env.ordersEnabled && env.invoiceEmailEnabled,
    // Every product sale tied to a guest (CART_GUEST_REQUIRED); the guest picker comes before checkout.
    cartGuest: env.ordersEnabled && env.cartGuestRequired,
    testPayment: env.ordersEnabled && /^(1|true|on|yes)$/i.test((process.env.TEST_PAYMENT_ENABLED ?? "").trim()),
    scanEnabled: env.scanEnabled,
    // Log out after this many minutes without a touch (Rik, 2026-12-11: 9). Env now; later an OS setting.
    idleMinutes: idleMinutes(process.env.IDLE_LOGOUT_MINUTES ?? undefined),
  });
}
