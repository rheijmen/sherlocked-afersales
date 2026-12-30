import { NextResponse } from "next/server";
import { parseLocation } from "@/config/app";
import { deviceFromHeaders, DEVICE_READER_HEADER } from "@/lib/device-gate";
import { fixedReaders } from "@/lib/device-binding";
import { findHost } from "@/lib/hosts";
import { isPairedReader, readerStatus } from "@/lib/readers";
import { readerErrorCode } from "@/lib/payment/reader-errors";
import { testPaymentRefusal, testPayments } from "@/lib/test-payment-runtime";
import type { TestPaymentState } from "@/lib/test-payment";

export const dynamic = "force-dynamic";

const view = (s: TestPaymentState) => ({ id: s.id, status: s.status, refund: s.refund ? (s.refund.ok ? "ok" : s.refund.detail === "pending" ? "pending" : "failed") : null, transactionCode: s.transactionCode });

// POST /api/test-payment { hostId, location?, readerId? }: EUR 1.00 on this tablet's Solo, refunded
// automatically. Amount fixed on the server. See src/lib/test-payment.ts.
export async function POST(req: Request) {
  const refused = testPaymentRefusal(req);
  if (refused) return refused;
  const body = (await req.json().catch(() => ({}))) as { hostId?: unknown; location?: unknown; readerId?: unknown };
  const host = await findHost(body.hostId).catch(() => null);
  if (!host) return NextResponse.json({ error: "unknown_host" }, { status: 400 });
  const device = deviceFromHeaders(req.headers);
  // Enrolled device: the server's binding wins. Whitelisted IP: the tablet's choice, checked against SumUp.
  const readerId = (device && fixedReaders().get(device)) || req.headers.get(DEVICE_READER_HEADER) || (typeof body.readerId === "string" ? body.readerId : "");
  if (!readerId) return NextResponse.json({ error: "reader_required" }, { status: 400 });
  if (!(await isPairedReader(readerId).catch(() => false))) return NextResponse.json({ error: "unknown_reader" }, { status: 400 });
  if ((await readerStatus(readerId))?.online === false) return NextResponse.json({ error: "reader_offline" }, { status: 409 });
  try {
    const r = await (await testPayments()).start({
      hostId: host.id,
      hostName: host.name,
      location: parseLocation(body.location) ?? "beurs",
      device,
      readerId,
    });
    if (!r.ok) return NextResponse.json(r, { status: 429 });
    return NextResponse.json({ ok: true, payment: view(r.state) }, { status: 201 });
  } catch (e) {
    const code = readerErrorCode(e);
    if (code) return NextResponse.json({ error: code }, { status: 409 });
    console.error("test payment start failed", e instanceof Error ? e.message.slice(0, 160) : "error");
    return NextResponse.json({ error: "test_payment_failed" }, { status: 502 });
  }
}
