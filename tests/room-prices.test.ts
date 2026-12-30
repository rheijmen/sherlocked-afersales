import { afterEach, describe, expect, it, vi } from "vitest";
import { DEMO_POOL_PRICES, livePools, mergeRoomPrices, roomPricesFromPools, type PoolPrices } from "@/lib/catalogue/room-prices";
import { quotePlayers } from "@/lib/players";

// Rik (2026-12-14): the room prices modal showed "volgt" for weekdays and for Sherlock's Brain Fog.
const rows = roomPricesFromPools(DEMO_POOL_PRICES);
const row = (room: string, n: number) => rows.find((r) => r.room === room && r.players === String(n));
const eur = (c: number | null | undefined) => (c == null ? null : c / 100);

describe("room prices from the ticket pool matrix (live readout 2026-12-14)", () => {
  it("every room has weekday and all-days prices, Brain Fog included", () => {
    expect([eur(row("The Vault", 4)?.weekdaysCents), eur(row("The Vault", 4)?.allDaysCents)]).toEqual([199, 209]);
    expect([eur(row("The Vault", 7)?.weekdaysCents), eur(row("The Vault", 7)?.allDaysCents)]).toEqual([239, 249]);
    expect([eur(row("The Architect", 2)?.weekdaysCents), eur(row("The Architect", 2)?.allDaysCents)]).toEqual([149, 159]);
    expect([eur(row("The Architect", 6)?.weekdaysCents), eur(row("The Architect", 6)?.allDaysCents)]).toEqual([179, 189]);
    expect([eur(row("The Alchemist", 4)?.weekdaysCents), eur(row("The Alchemist", 4)?.allDaysCents)]).toEqual([229, 239]);
    for (const [n, p] of [[2, 90], [3, 120], [4, 140], [5, 150], [6, 165]]) expect([eur(row("Sherlock's Brain Fog", n)?.weekdaysCents), eur(row("Sherlock's Brain Fog", n)?.allDaysCents)]).toEqual([p, p]);
    expect(rows.every((r) => r.weekdaysCents !== null && r.allDaysCents !== null)).toBe(true);
    expect(rows.map((r) => r.room).filter((v, i, a) => a.indexOf(v) === i)).toEqual(["The Architect", "The Vault", "The Alchemist", "Sherlock's Brain Fog"]);
  });

  it("only live pools and current rows count: OLD/deleted pools, disabled, expired, future, per-person and range rows are skipped", () => {
    expect(livePools([{ iTicketPool: 1, name: "OLD - Weekdays" }, { iTicketPool: 2, name: "Weekdays", deleted: true }, { iTicketPool: 3, name: "Weekdays" }]).map((p) => p.iTicketPool)).toEqual([3]);
    const now = new Date("2026-12-14T12:00:00Z");
    const ev: PoolPrices = {
      iEvent: 12943,
      pools: [
        {
          name: "Weekdays",
          rows: [
            { minOrder: 2, maxOrder: 2, type: "total", price: 149 },
            { minOrder: 3, maxOrder: 3, type: "total", price: 999, disabledAt: "2026-01-01T00:00:00Z" },
            { minOrder: 4, maxOrder: 4, type: "total", price: 999, validThru: "2026-12-01T00:00:00Z" },
            { minOrder: 5, maxOrder: 5, type: "total", price: 999, validFrom: "2027-01-01T00:00:00Z" },
            { minOrder: 6, maxOrder: 6, type: "person", price: 30 },
            { minOrder: 2, maxOrder: 6, type: "total", price: 1 },
            { minOrder: 2, maxOrder: 2, type: "total", price: 155, validFrom: "2026-12-10T00:00:00Z" }, // newer row wins
          ],
        },
      ],
    };
    expect(roomPricesFromPools([ev], now)).toEqual([{ room: "The Architect", players: "2", weekdaysCents: 15500, allDaysCents: null }]);
  });

  it("columns by pool name, not id; unknown events are ignored", () => {
    const r = roomPricesFromPools([{ iEvent: 12770, pools: [{ name: "Weekends / Holidays", rows: [{ minOrder: 4, maxOrder: 4, type: "total", price: 209 }] }, { name: "Weekdays", rows: [{ minOrder: 4, maxOrder: 4, type: "total", price: 199 }] }] }, { iEvent: 1, pools: [] }]);
    expect(r).toEqual([{ room: "The Vault", players: "4", weekdaysCents: 19900, allDaysCents: 20900 }]);
  });

  it("fallback: rooms the matrix did not give keep the item-name rows; no matrix at all -> item rows", () => {
    const items = [{ room: "The Vault", players: "4", weekdaysCents: null, allDaysCents: 20900 }, { room: "The Architect", players: "2", weekdaysCents: null, allDaysCents: 15900 }];
    const pools = [{ room: "The Architect", players: "2", weekdaysCents: 14900, allDaysCents: 15900 }];
    expect(mergeRoomPrices(pools, items)).toEqual([pools[0], items[0]]);
    expect(mergeRoomPrices(null, items)).toBe(items);
    expect(mergeRoomPrices([], items)).toBe(items);
  });
});

describe("Players preview (quotePlayers) with the matrix", () => {
  it("weekday bookings now use the weekday price (before: fell back to the weekend price)", () => {
    expect(quotePlayers(rows, { room: "The Architect", players: 2, weekend: false }, 2)).toMatchObject({ ok: true, currentCents: 14900, newCents: 15900, diffCents: 1000 });
    expect(quotePlayers(rows, { room: "The Architect", players: 2, weekend: true }, 2)).toMatchObject({ ok: true, currentCents: 15900, newCents: 16900, diffCents: 1000 });
    expect(quotePlayers(rows, { room: "The Vault", players: 4, weekend: false }, 3)).toMatchObject({ ok: true, diffCents: 4000 });
    expect(quotePlayers(rows, { room: "The Vault", players: 6, weekend: false }, 2)).toMatchObject({ ok: false, reason: "over_max", max: 7 });
  });
  it("Sherlock's Brain Fog can now be quoted (max from the matrix: 6)", () => {
    expect(quotePlayers(rows, { room: "Sherlock's Brain Fog", players: 2, weekend: false }, 2)).toMatchObject({ ok: true, currentCents: 9000, newCents: 14000, diffCents: 5000, max: 6 });
    expect(quotePlayers(rows, { room: "Sherlock's Brain Fog", players: 6, weekend: true }, 1)).toMatchObject({ ok: false, reason: "over_max", max: 6 });
  });
});

describe("live read: failure falls back to the item names", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
    vi.doUnmock("@/lib/quinbook/client");
  });
  it("pool read throws -> catalogue still builds, room prices from the item names", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    const { demoStock } = await import("@/lib/catalogue/demo");
    vi.doMock("@/lib/quinbook/client", () => ({
      quinbookGet: async (path: string) => {
        if (path === "/v1/stock/en") return demoStock();
        throw new Error("HTTP 500");
      },
    }));
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const { getFreshCatalogue } = await import("@/lib/catalogue/source");
    const { buildRoomPrices } = await import("@/lib/catalogue/build");
    const c = await getFreshCatalogue();
    expect(c.roomPrices).toEqual(buildRoomPrices(demoStock().items));
    expect(err).toHaveBeenCalled();
    err.mockRestore();
  });
  it("pool read OK -> matrix rows win; read once per cache window", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    const { demoStock } = await import("@/lib/catalogue/demo");
    let poolReads = 0;
    vi.doMock("@/lib/quinbook/client", () => ({
      quinbookGet: async (path: string) => {
        if (path === "/v1/stock/en") return demoStock();
        const ev = DEMO_POOL_PRICES.find((e) => path.startsWith(`/v1/event/${e.iEvent}?`));
        if (ev) return [{ ticketpools: [{ iTicketPool: 900, name: "OLD - Weekdays" }, ...ev.pools.map((p, i) => ({ iTicketPool: ev.iEvent * 10 + i, name: p.name }))] }];
        const m = path.match(/^\/v1\/Event\/(\d+)\/ticketpools\/(\d+)\/prices$/);
        if (m) {
          poolReads++;
          if (m[2] === "900") throw new Error("OLD pool must not be read");
          const e = DEMO_POOL_PRICES.find((x) => x.iEvent === Number(m[1]))!;
          return e.pools[Number(m[2]) - e.iEvent * 10].rows;
        }
        throw new Error(`unexpected ${path}`);
      },
    }));
    const { getFreshCatalogue } = await import("@/lib/catalogue/source");
    const c = await getFreshCatalogue();
    expect(c.roomPrices).toEqual(rows);
    await getFreshCatalogue();
    expect(poolReads).toBe(7); // 2+2+2+1 pools, once (cached for the second fresh read)
  });
});
