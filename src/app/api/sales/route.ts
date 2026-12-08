import { NextResponse } from "next/server";
import { serverEnv } from "@/lib/env";
import { saleService } from "@/lib/order/runtime";
import { sanitizeLines } from "@/lib/order/lines";
import type { SaleRequest } from "@/lib/order/types";
import { publicSale } from "./view";

export const dynamic = "force-dynamic";

// POST /api/sales: start a sale (re-check -> log -> amount on the reader).
// Behind the ORDERS_ENABLED feature flag, OFF by default: answers 503 and does nothing.
export async function POST(req: Request) {
  if (!serverEnv().ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  let body: SaleRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (!body?.clientSaleId || !body.hostId || !Array.isArray(body.lines)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  body = { ...body, lines: sanitizeLines(body.lines) };
  try {
    const result = await saleService.start(body);
    if (!result.ok) return NextResponse.json(result, { status: 422 });
    return NextResponse.json({ ok: true, sale: publicSale(result.sale) }, { status: 201 });
  } catch (e) {
    console.error("sale start failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "sale_failed", message: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
