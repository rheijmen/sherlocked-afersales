import "server-only";
import { randomUUID } from "node:crypto";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { bookingByRef, guestDirectory } from "@/lib/guests";
import { sumupProvider } from "@/lib/payment/sumup";
import { findHost } from "@/lib/hosts";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";
import { invalidatePickupCache, pickupPayEnabled, pickupPayInfos } from "@/lib/pickup-server";
import { quinbookInvoiceSender } from "@/lib/quinbook/invoice";
import { playersQuotesFor } from "./pricing";
import { isPairedReader, readerStatus } from "@/lib/readers";
import { serverEnv } from "@/lib/env";
import { osDb, osDbEnabled } from "@/lib/os-db";
import { createOsSaleLog } from "./os-log";
import { parseCapCents } from "@/lib/payment/cap";
import { createSaleService } from "./service";
import { DuplicateSaleError, matchesCondition, type Sale, type SaleLog } from "./types";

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
  async updateIf(s, cond) {
    const cur = sales.get(s.id);
    if (!cur || !matchesCondition(cur, cond)) return false;
    sales.set(s.id, structuredClone(s));
    return true;
  },
  async get(id) {
    const s = sales.get(id);
    return s ? structuredClone(s) : null;
  },
  async findByClientSaleId(c) {
    for (const s of sales.values()) if (s.clientSaleId === c) return structuredClone(s);
    return null;
  },
  async openInvoices(hostId) {
    return [...sales.values()].filter((s) => s.hostId === hostId && s.status === "booked" && (s.invoice?.status === "pending" || s.invoice?.status === "failed")).map((s) => structuredClone(s));
  },
};

// Sale log choice: OS_SALES_LOG_ENABLED (off by default) + DATABASE_URL -> the OS database
// (aftersales_sales/_lines for reports, aftersales_app_sessions for in-flight state). Off: the
// in-memory log above, and no database driver is even loaded.
let chosen: Promise<SaleLog> | null = null;
function saleLog(): Promise<SaleLog> {
  chosen ??= (async () => {
    if (!serverEnv().osSalesLog) return memorySaleLog;
    if (!osDbEnabled()) throw new Error("OS_SALES_LOG_ENABLED is on but DATABASE_URL is not set");
    return createOsSaleLog(await osDb(), {
      tips: serverEnv().tipsEnabled,
      onSyncError: (id, e) => console.error("OS sale log sync failed (retried on next poll)", { saleId: id, message: e instanceof Error ? e.message : String(e) }),
    });
  })();
  return chosen;
}
const lazyLog: SaleLog = {
  create: async (s) => (await saleLog()).create(s),
  update: async (s) => (await saleLog()).update(s),
  updateIf: async (s, c) => (await saleLog()).updateIf!(s, c),
  get: async (id) => (await saleLog()).get(id),
  findByClientSaleId: async (c) => (await saleLog()).findByClientSaleId(c),
  openInvoices: async (h) => (await saleLog()).openInvoices?.(h) ?? [],
};

export const saleService = createSaleService({
  freshCatalogue: getFreshCatalogue,
  findHost: (id, location) => findHost(id, location),
  isReader: (id) => isPairedReader(id),
  tipsEnabled: serverEnv().tipsEnabled,
  invoiceEnabled: () => serverEnv().invoiceEmailEnabled,
  invoices: quinbookInvoiceSender,
  cartGuestRequired: () => serverEnv().cartGuestRequired,
  readerOnline: async (id) => (await readerStatus(id))?.online ?? null,
  payment: sumupProvider,
  orders: {
    ...quinbookOrderBooker,
    async book(input) {
      const booked = await quinbookOrderBooker.book(input);
      if (input.lines.some((l) => l.kind === "pickup")) invalidatePickupCache(); // card shows "Betaald" at once
      return booked;
    },
  },
  pickupOrders: pickupPayInfos,
  // Off until the OS release that accepts pickup rows (migration 0020, nullable VAT) is live.
  pickupPay: () => pickupPayEnabled(),
  log: lazyLog,
  guests: guestDirectory,
  bookings: bookingByRef,
  playersQuotes: playersQuotesFor,
  newId: () => randomUUID(),
  // Same cap and default as the SumUp provider (src/lib/payment/sumup.ts).
  // Invalid value: null, and the sale service refuses every card payment (payment_misconfigured).
  maxAmountCents: parseCapCents(process.env.SUMUP_MAX_AMOUNT_CENTS),
});
