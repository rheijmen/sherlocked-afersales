import "server-only";
import { randomUUID } from "node:crypto";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { bookingByRef, guestDirectory } from "@/lib/guests";
import { sumupProvider } from "@/lib/payment/sumup";
import { findHost } from "@/lib/hosts";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";
import { playersQuotesFor } from "./pricing";
import { isPairedReader } from "@/lib/readers";
import { serverEnv } from "@/lib/env";
import { createOsSaleLog, type SqlClient } from "./os-log";
import { createSaleService } from "./service";
import { DuplicateSaleError, type Sale, type SaleLog } from "./types";

// In-memory sales log. GOOD ENOUGH FOR THE SKELETON ONLY: on Vercel each serverless
// instance has its own memory, so sales would get lost. Before ORDERS_ENABLED goes on,
// replace with a real store (the OS stream decides where: Sherlocked OS database or a
// small Postgres). The SaleLog interface is the seam.
const sales = new Map<string, Sale>();
export const memorySaleLog: SaleLog = {
  async create(s) {
    if (sales.has(s.id)) throw new DuplicateSaleError(s.id);
    sales.set(s.id, structuredClone(s));
  },
  async update(s) {
    sales.set(s.id, structuredClone(s));
  },
  async get(id) {
    const s = sales.get(id);
    return s ? structuredClone(s) : null;
  },
  async findByClientSaleId(c) {
    for (const s of sales.values()) if (s.clientSaleId === c) return structuredClone(s);
    return null;
  },
};

// Sale log choice: OS_SALES_LOG_ENABLED (off by default) + DATABASE_URL -> the OS database
// (aftersales_sales/_lines for reports, aftersales_app_sessions for in-flight state). Off: the
// in-memory log above, and no database driver is even loaded.
let chosen: Promise<SaleLog> | null = null;
function saleLog(): Promise<SaleLog> {
  chosen ??= (async () => {
    const url = (process.env.DATABASE_URL ?? "").trim();
    if (!serverEnv().osSalesLog) return memorySaleLog;
    if (!url) throw new Error("OS_SALES_LOG_ENABLED is on but DATABASE_URL is not set");
    const { default: postgres } = await import("postgres");
    // Same settings as Sherlocked OS (prepare: false for the pooler); small pool per instance.
    const pg = postgres(url, { prepare: false, max: 3, idle_timeout: 20 });
    const client: SqlClient = { query: (text, params) => pg.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]> };
    return createOsSaleLog(client, { onSyncError: (id, e) => console.error("OS sale log sync failed (retried on next poll)", { saleId: id, message: e instanceof Error ? e.message : String(e) }) });
  })();
  return chosen;
}
const lazyLog: SaleLog = {
  create: async (s) => (await saleLog()).create(s),
  update: async (s) => (await saleLog()).update(s),
  get: async (id) => (await saleLog()).get(id),
  findByClientSaleId: async (c) => (await saleLog()).findByClientSaleId(c),
};

export const saleService = createSaleService({
  freshCatalogue: getFreshCatalogue,
  findHost: (id) => findHost(id),
  isReader: (id) => isPairedReader(id),
  payment: sumupProvider,
  orders: quinbookOrderBooker,
  log: lazyLog,
  guests: guestDirectory,
  bookings: bookingByRef,
  playersQuotes: playersQuotesFor,
  newId: () => randomUUID(),
});
