import "server-only";
import { randomUUID } from "node:crypto";
import { getFreshCatalogue } from "@/lib/catalogue/source";
import { bookingByRef, guestDirectory } from "@/lib/guests";
import { sumupProvider } from "@/lib/payment/sumup";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";
import { playersQuotesFor } from "./pricing";
import { findHost } from "@/lib/hosts";
import { isPairedReader } from "@/lib/readers";
import { createSaleService } from "./service";
import type { Sale, SaleLog } from "./types";

// In-memory sales log. GOOD ENOUGH FOR THE SKELETON ONLY: on Vercel each serverless
// instance has its own memory, so sales would get lost. Before ORDERS_ENABLED goes on,
// replace with a real store (the OS stream decides where: Sherlocked OS database or a
// small Postgres). The SaleLog interface is the seam.
const sales = new Map<string, Sale>();
export const memorySaleLog: SaleLog = {
  async create(s) {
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

export const saleService = createSaleService({
  freshCatalogue: getFreshCatalogue,
  findHost: (id) => findHost(id),
  isReader: (id) => isPairedReader(id),
  payment: sumupProvider,
  orders: quinbookOrderBooker,
  log: memorySaleLog,
  guests: guestDirectory,
  bookings: bookingByRef,
  playersQuotes: playersQuotesFor,
  newId: () => randomUUID(),
});
