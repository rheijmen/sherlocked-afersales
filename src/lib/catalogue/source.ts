import "server-only";
import { serverEnv } from "@/lib/env";
import { quinbookGet } from "@/lib/quinbook/client";
import type { QuinbookStockResponse } from "@/lib/quinbook/types";
import { buildCatalogue } from "./build";
import { demoStock } from "./demo";
import type { Catalogue } from "./types";

// Where the catalogue comes from. Live: Quinbook GET /v1/stock/en (read-only).
// A short server-side cache protects Quinbook when several tablets refresh at once;
// the tablet itself keeps the catalogue for a day (see CATALOGUE_MAX_AGE_MS).

const SERVER_CACHE_MS = 5 * 60 * 1000;
let cache: { at: number; catalogue: Catalogue } | null = null;

export class LiveMisconfiguredError extends Error {
  constructor() {
    super("DATA_MODE=live but QUINBOOK_CLIENT_ID / QUINBOOK_CLIENT_SECRET are missing");
    this.name = "LiveMisconfiguredError";
  }
}

async function readStock(): Promise<{ stock: QuinbookStockResponse; source: "demo" | "live" }> {
  // Never fall back to demo data when live was asked for: every price and stock check would be fake.
  if (serverEnv().misconfigured) throw new LiveMisconfiguredError();
  if (serverEnv().dataMode === "demo") return { stock: demoStock(), source: "demo" };
  return { stock: await quinbookGet<QuinbookStockResponse>("/v1/stock/en"), source: "live" };
}

/** Catalogue for display. May be up to SERVER_CACHE_MS old. */
export async function getCatalogue(): Promise<Catalogue> {
  if (cache && Date.now() - cache.at < SERVER_CACHE_MS) return cache.catalogue;
  return getFreshCatalogue();
}

/** Always reads Quinbook again. Used to re-check price and stock right before payment. */
export async function getFreshCatalogue(): Promise<Catalogue> {
  const { stock, source } = await readStock();
  const catalogue = buildCatalogue(stock, { source });
  cache = { at: Date.now(), catalogue };
  return catalogue;
}
