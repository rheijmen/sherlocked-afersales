import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";
import { publicSale } from "../view";

export const dynamic = "force-dynamic";

// GET /api/sales/{id}: advance and read a sale (the tablet polls this while the guest pays).
export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!serverEnv().ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  const { id } = await ctx.params;
  try {
    const sale = await saleService.poll(id);
    if (!sale) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ sale: publicSale(sale) });
  } catch (e) {
    console.error("sale poll failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "poll_failed" }, { status: 500 });
  }
}
