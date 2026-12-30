import "server-only";
import { serverEnv } from "@/lib/env";
import { quinbookGet } from "@/lib/quinbook/client";
import type { QuinbookStockResponse } from "@/lib/quinbook/types";
import { ROOM_EVENTS } from "@/config/app";
import { buildCatalogue } from "./build";
import { demoStock } from "./demo";
import { DEMO_POOL_PRICES, livePools, mergeRoomPrices, roomPricesFromPools, type PoolPrices, type QbPool, type QbPoolPriceRow } from "./room-prices";
import type { RoomPriceRow } from "./types";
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

// Room prices from the ticket pool matrix (read-only). Prices change rarely: own cache, longer than the
// catalogue's, so the fresh read before every payment does not re-read 4 events and 7 pools. A failed
// read keeps the last good matrix; without one the rows from the voucher item names stay (then "volgt").
const ROOM_PRICES_CACHE_MS = 30 * 60 * 1000;
let poolCache: { at: number; rows: RoomPriceRow[] } | null = null;

async function readPoolPrices(): Promise<PoolPrices[]> {
  const one = <T>(body: T | T[]): T | undefined => (Array.isArray(body) ? body[0] : body);
  return Promise.all(
    Object.keys(ROOM_EVENTS).map(async (id) => {
      const iEvent = Number(id);
      const ev = one(await quinbookGet<{ ticketpools?: QbPool[] } | { ticketpools?: QbPool[] }[]>(`/v1/event/${iEvent}?lang=en`));
      const pools = await Promise.all(
        livePools(ev?.ticketpools).map(async (p) => {
          const rows = await quinbookGet<QbPoolPriceRow[]>(`/v1/Event/${iEvent}/ticketpools/${p.iTicketPool}/prices`);
          return { name: p.name ?? "", rows: Array.isArray(rows) ? rows : [] };
        }),
      );
      return { iEvent, pools };
    }),
  );
}

async function roomPricesFromMatrix(source: "demo" | "live"): Promise<RoomPriceRow[] | null> {
  if (source === "demo") return roomPricesFromPools(DEMO_POOL_PRICES);
  if (poolCache && Date.now() - poolCache.at < ROOM_PRICES_CACHE_MS) return poolCache.rows;
  try {
    const rows = roomPricesFromPools(await readPoolPrices());
    if (rows.length) poolCache = { at: Date.now(), rows };
    return rows.length ? rows : (poolCache?.rows ?? null);
  } catch (e) {
    console.error("room prices: ticket pool read failed, using the last good matrix or the item names", e instanceof Error ? e.message : e);
    return poolCache?.rows ?? null;
  }
}

/** Catalogue for display. May be up to SERVER_CACHE_MS old. */
export async function getCatalogue(): Promise<Catalogue> {
  if (cache && Date.now() - cache.at < SERVER_CACHE_MS) return cache.catalogue;
  return getFreshCatalogue();
}

/** Always reads Quinbook again. Used to re-check price and stock right before payment. */
export async function getFreshCatalogue(): Promise<Catalogue> {
  const { stock, source } = await readStock();
  const built = buildCatalogue(stock, { source });
  const catalogue = { ...built, roomPrices: mergeRoomPrices(await roomPricesFromMatrix(source), built.roomPrices) };
  cache = { at: Date.now(), catalogue };
  return catalogue;
}
