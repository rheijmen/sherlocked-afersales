import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";
import { publicSale } from "../../view";

export const dynamic = "force-dynamic";

// POST /api/sales/{id}/invoice { hostId }: send the invoice again ("Opnieuw versturen", max 3) or now
// (login notice). Only the sale's own host. The sale itself is never changed.
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const env = serverEnv();
  if (!env.ordersEnabled || !env.invoiceEmailEnabled) return NextResponse.json({ error: "invoice_disabled" }, { status: 503 });
  const { id } = await ctx.params;
  let body: { hostId?: unknown };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (typeof body.hostId !== "string" || !body.hostId) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const r = await saleService.retryInvoice(id, body.hostId);
    if (!r.ok) return NextResponse.json({ error: r.error }, { status: r.error === "not_found" ? 404 : r.error === "forbidden" ? 403 : 409 });
    return NextResponse.json({ sale: publicSale(r.sale) });
  } catch (e) {
    console.error("invoice retry failed", e instanceof Error ? e.message.slice(0, 120) : "error");
    return NextResponse.json({ error: "invoice_failed" }, { status: 500 });
  }
}
