import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";
import { publicInvoice } from "@/lib/order/invoice";

export const dynamic = "force-dynamic";

// GET /api/invoices/open?hostId=: the login notice "Factuur nog niet verstuurd" (Rik, 2026-12-16,
// option a). This host's booked sales of the last 7 days whose invoice is pending or failed.
// Masked address and order number only.
export async function GET(req: Request) {
  const env = serverEnv();
  if (!env.ordersEnabled || !env.invoiceEmailEnabled) return NextResponse.json({ invoices: [] });
  const hostId = new URL(req.url).searchParams.get("hostId") ?? "";
  if (!hostId || hostId.length > 80) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  try {
    const sales = await saleService.openInvoices(hostId);
    return NextResponse.json({
      invoices: sales.map((s) => ({ saleId: s.id, orderNumber: s.order?.orderNumber ?? null, createdAt: s.createdAt, totalCents: s.totalCents, invoice: publicInvoice(s.invoice) })),
    });
  } catch (e) {
    console.error("open invoices failed", e instanceof Error ? e.message.slice(0, 120) : "error");
    return NextResponse.json({ invoices: [] });
  }
}
