import { NextResponse } from "next/server";
import { parseLocation } from "@/config/app";
import { serverEnv } from "@/lib/env";
import { deviceFromHeaders, DEVICE_READER_HEADER, gateConfig } from "@/lib/device-gate";
import { fixedReaders } from "@/lib/device-binding";
import { saleService } from "@/lib/order/runtime";
import { osDbEnabled } from "@/lib/os-db";
import { lineLimitProblem, sanitizeLines } from "@/lib/order/lines";
import type { SaleRequest } from "@/lib/order/types";
import { publicSale } from "./view";

export const dynamic = "force-dynamic";

// POST /api/sales: start a sale (re-check -> log -> amount on the reader).
// Behind the ORDERS_ENABLED feature flag, OFF by default: answers 503 and does nothing.
export async function POST(req: Request) {
  if (!serverEnv().ordersEnabled) return NextResponse.json({ error: "orders_disabled" }, { status: 503 });
  // No payment without a durable sale log (OS database): otherwise a paid sale whose Quinbook
  // order fails lives only in one serverless instance's memory. Checked before the Solo is touched.
  if (!osDbEnabled()) {
    console.error("sale refused: ORDERS_ENABLED is on but the OS sale log is off (OS_SALES_LOG_ENABLED / DATABASE_URL)");
    return NextResponse.json({ error: "durable_log_required" }, { status: 503 });
  }
  let body: SaleRequest;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad_json" }, { status: 400 });
  }
  if (!body?.clientSaleId || !body.hostId || !Array.isArray(body.lines)) return NextResponse.json({ error: "bad_request" }, { status: 400 });
  const location = parseLocation(body.location);
  if (!location) return NextResponse.json({ error: "bad_location" }, { status: 400 });
  const limit = lineLimitProblem(body.lines);
  if (limit) return NextResponse.json({ error: limit }, { status: 400 });
  body = { ...body, location, lines: sanitizeLines(body.lines) };
  // With the device gate on, the server decides the reader: the enrolled iPad's bound Solo (fixed
  // binding or the one in its signed cookie). Whatever reader the browser sent is ignored.
  // A tablet that got in by its whitelisted IP address has no device identity: it sends the Solo it
  // chose (kept on the tablet), and the sale service checks that id against the paired readers.
  const device = deviceFromHeaders(req.headers);
  if (gateConfig(process.env).enabled && device) {
    const reader = fixedReaders().get(device) || req.headers.get(DEVICE_READER_HEADER) || undefined;
    body = { ...body, readerId: reader, deviceName: device };
  } else {
    body = { ...body, deviceName: undefined };
  }
  try {
    const result = await saleService.start(body);
    if (!result.ok) return NextResponse.json(result, { status: 422 });
    return NextResponse.json({ ok: true, sale: publicSale(result.sale) }, { status: 201 });
  } catch (e) {
    console.error("sale start failed", e instanceof Error ? e.message : e);
    return NextResponse.json({ error: "sale_failed" }, { status: 500 });
  }
}
