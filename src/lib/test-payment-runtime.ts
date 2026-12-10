import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { NextResponse } from "next/server";
import { ACCESS_HEADER, gateConfig } from "@/lib/device-gate";
import { serverEnv } from "@/lib/env";
import { osDb, osDbEnabled } from "@/lib/os-db";
import { sumupProvider } from "@/lib/payment/sumup";
import { refundTransaction } from "@/lib/sumup/refund";
import { createTestPayments } from "@/lib/test-payment";

/** Refusal unless every switch for the EUR 1.00 test payment is on; null when allowed. */
export function testPaymentRefusal(req: Request, env: Record<string, string | undefined> = process.env): NextResponse | null {
  const on = (v: string | undefined) => /^(1|true|on|yes)$/i.test((v ?? "").trim());
  if (!on(env.TEST_PAYMENT_ENABLED)) return NextResponse.json({ error: "test_payment_disabled" }, { status: 503 });
  if (!serverEnv().ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  // Never while the site is open: the access check must be on and passed (whitelisted IP or device).
  if (!gateConfig(env).enabled) return NextResponse.json({ error: "test_payment_locked", reason: "access_check_off" }, { status: 503 });
  const access = req.headers.get(ACCESS_HEADER);
  if (access !== "ip" && access !== "device") return NextResponse.json({ error: "test_payment_locked", reason: "not_allowed" }, { status: 401 });
  if (!osDbEnabled()) return NextResponse.json({ error: "durable_log_required" }, { status: 503 });
  return null;
}

let instance: Promise<ReturnType<typeof createTestPayments>> | null = null;
export function testPayments() {
  instance ??= osDb().then((sql) => createTestPayments({ sql, payment: sumupProvider, refund: (id) => refundTransaction(id) }));
  return instance;
}
