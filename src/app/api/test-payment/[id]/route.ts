import { NextResponse } from "next/server";
import { testPaymentRefusal, testPayments } from "@/lib/test-payment-runtime";

export const dynamic = "force-dynamic";

// GET /api/test-payment/{id}: advance and read one test payment (the tablet polls this).
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const refused = testPaymentRefusal(req);
  if (refused) return refused;
  const { id } = await ctx.params;
  if (!/^test-[0-9a-f-]{36}$/.test(id)) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    const s = await (await testPayments()).poll(id);
    if (!s) return NextResponse.json({ error: "not_found" }, { status: 404 });
    const refund = s.refund ? (s.refund.ok ? "ok" : s.refund.detail === "pending" ? "pending" : "failed") : null;
    return NextResponse.json({ payment: { id: s.id, status: s.status, refund, transactionCode: s.transactionCode } });
  } catch (e) {
    console.error("test payment poll failed", e instanceof Error ? e.message.slice(0, 160) : "error");
    return NextResponse.json({ error: "poll_failed" }, { status: 500 });
  }
}
