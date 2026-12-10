import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";
import { publicSale } from "../../view";

export const dynamic = "force-dynamic";

// POST /api/sales/{id}/cancel: stop the payment on the reader.
export async function POST(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!serverEnv().ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  const { id } = await ctx.params;
  const sale = await saleService.cancel(id);
  if (!sale) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ sale: publicSale(sale) });
}
