import "server-only";
import type { LocationId } from "@/config/app";

// Server-only environment. Nothing here may be imported by a client component:
// `server-only` makes the build fail if that happens.

export type DataMode = "demo" | "live";

function flag(name: string): boolean {
  return /^(1|true|on|yes)$/i.test(process.env[name] ?? "");
}

/** Env value with surrounding whitespace/newlines removed (values pasted into Vercel often end in a newline). */
const clean = (name: string) => (process.env[name] ?? "").trim();

export function serverEnv() {
  const hasQuinbook = !!(clean("QUINBOOK_CLIENT_ID") && clean("QUINBOOK_CLIENT_SECRET"));
  const requested = (process.env.DATA_MODE ?? "").toLowerCase();
  // Demo unless live is asked for explicitly AND credentials exist.
  const dataMode: DataMode = requested === "live" && hasQuinbook ? "live" : "demo";
  return {
    dataMode,
    hasQuinbook,
    /**
     * Live was asked for but the Quinbook credentials are missing. Shown as an error, never served
     * as demo data (a preview silently ran on demo data; Rik, 2026-12-09).
     */
    misconfigured: requested === "live" && !hasQuinbook,
    // Production host (3 servers). api3.quinbook.com is Quinbook's dev host on the same database;
    // use it only to test against their dev on purpose (booking portal quinbook skill, 2026-08-29).
    quinbookBaseUrl: (process.env.QUINBOOK_BASE_URL || "https://api.quinbook.com").replace(/\/$/, ""),
    /**
     * Feature flag for the order route (Quinbook cart -> checkout -> payment "sumup").
     * OFF by default. Turning it on creates live orders: needs Rik's OK.
     */
    ordersEnabled: flag("ORDERS_ENABLED"),
    /**
     * Write the sale log + in-flight state to the Sherlocked OS database (DATABASE_URL). OFF by
     * default: then no connection is opened and the in-memory log is used.
     */
    osSalesLog: flag("OS_SALES_LOG_ENABLED"),
    /** QR scanning of care cards: an extra after launch (Rik, 2026-12-08). Off by default; code entry is primary. */
    scanEnabled: flag("QR_SCAN_ENABLED"),
    /**
     * The "Test Account" host (EUR 1 tests). Hidden in live mode unless TEST_HOST_ENABLED is on
     * (security review 2026-12-15): anyone at the counter could pick it. Demo always shows it.
     */
    testHostEnabled: dataMode === "demo" || flag("TEST_HOST_ENABLED"),
    /**
     * Tips ("Fooi", Rik 2026-12-15). Off by default: only on once OS has aftersales_sales.tip_cents,
     * because a sale with a tip writes that column.
     */
    tipsEnabled: flag("TIPS_ENABLED"),
    /** "Factuur mailen naar..." in the cart (Rik, 2026-12-16). Off by default. Needs ORDERS_ENABLED. */
    invoiceEmailEnabled: flag("INVOICE_EMAIL_ENABLED"),
    /** Every product sale tied to a guest; R2 walk-in no longer reached (Rik, 2026-12-16). Off by default. */
    cartGuestRequired: flag("CART_GUEST_REQUIRED"),
    /**
     * "Nog een ronde?" / "Volgende keer" (docs/streams/upsell.md section 8): a host books a room for the guest.
     * Off by default. Live it also needs CRON_SECRET: without the sweep an abandoned sale would keep a slot closed.
     */
    route2Enabled: flag("ROUTE2_ENABLED") && (dataMode === "demo" || !!clean("CRON_SECRET")),
    /** Only offer slots with a host on the L1nda roster. On unless switched off here, in this one place. */
    route2HostCheck: !/^(0|false|off|no)$/i.test(clean("ROUTE2_HOST_CHECK")),
    defaultLocation: (process.env.APP_LOCATION === "alchemist" ? "alchemist" : "beurs") as LocationId,
  };
}

export function quinbookCredentials() {
  const id = clean("QUINBOOK_CLIENT_ID");
  const secret = clean("QUINBOOK_CLIENT_SECRET");
  if (!id || !secret) throw new Error("Quinbook credentials missing (QUINBOOK_CLIENT_ID / QUINBOOK_CLIENT_SECRET)");
  return { id, secret };
}
