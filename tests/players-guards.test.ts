import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { lineLimitProblem, MAX_LINES } from "@/lib/order/lines";
import { guardPlayers } from "@/lib/order/players-guard";
import { createSaleService } from "@/lib/order/service";
import type { BookingInfo } from "@/lib/players";
import { quinbookOrderBooker } from "@/lib/quinbook/orders";

// Security review 2026-12-15: players quote/commit only for today's bookings and a known host;
// bounded lines; players lines refused before pricing while they cannot be booked.

const host = HOSTS.find((h) => !h.test)!;
const today = { ref: "qb-100-1", room: "The Vault", players: 4 } as unknown as BookingInfo;
const deps = {
  findHost: async (id: unknown) => (id === host.id ? host : null),
  bookingByRef: async (ref: string) => (ref === today.ref ? today : null),
};

describe("guardPlayers", () => {
  it("passes a known host and a booking from today's list", async () => {
    expect(await guardPlayers({ hostId: host.id, bookingRef: "qb-100-1", add: 2 }, deps)).toEqual({ ok: true, booking: today, add: 2, hostId: host.id });
  });
  it("refuses any other order number before Quinbook is asked", async () => {
    expect(await guardPlayers({ hostId: host.id, bookingRef: "qb-999-9", add: 1 }, deps)).toMatchObject({ ok: false, status: 404, error: "unknown_booking" });
  });
  it("refuses without a known host", async () => {
    expect(await guardPlayers({ bookingRef: "qb-100-1", add: 1 }, deps)).toMatchObject({ ok: false, status: 403 });
    expect(await guardPlayers({ hostId: "nobody", bookingRef: "qb-100-1", add: 1 }, deps)).toMatchObject({ ok: false, status: 403 });
  });
  it("refuses odd amounts and refs", async () => {
    for (const add of [0, -1, 1.5, "x", 21]) expect(await guardPlayers({ hostId: host.id, bookingRef: "qb-100-1", add }, deps)).toMatchObject({ ok: false, status: 400 });
    expect(await guardPlayers({ hostId: host.id, bookingRef: 42, add: 1 }, deps)).toMatchObject({ ok: false, status: 400 });
  });
  it("fails closed when the host or booking list cannot be read", async () => {
    const broken = async () => { throw new Error("down"); };
    expect(await guardPlayers({ hostId: host.id, bookingRef: "qb-100-1", add: 1 }, { ...deps, findHost: broken })).toMatchObject({ ok: false, status: 503 });
    expect(await guardPlayers({ hostId: host.id, bookingRef: "qb-100-1", add: 1 }, { ...deps, bookingByRef: broken })).toMatchObject({ ok: false, status: 503 });
  });
});

describe("line limits", () => {
  it("caps lines per request and players lines at one", () => {
    expect(lineLimitProblem(Array.from({ length: MAX_LINES }, () => ({ itemId: 1, qty: 1 })))).toBeNull();
    expect(lineLimitProblem(Array.from({ length: MAX_LINES + 1 }, () => ({ itemId: 1, qty: 1 })))).toBe("too_many_lines");
    expect(lineLimitProblem([{ type: "players" }])).toBeNull();
    expect(lineLimitProblem([{ type: "players" }, { type: "players" }])).toBe("too_many_players_lines");
    expect(lineLimitProblem("nope")).toBeNull();
  });
});

describe("sale service: players refused before pricing", () => {
  it("no booking lookup, no players quote, no OS row", async () => {
    const catalogue = buildCatalogue(demoStock(), { source: "demo" });
    let lookups = 0;
    let created = 0;
    const svc = createSaleService({
      freshCatalogue: async () => (lookups++, catalogue),
      payment: { name: "demo", startCheckout: async () => ({ checkoutId: "c" }), getResult: async () => ({ status: "pending" }), cancel: async () => {} },
      orders: { book: async () => { throw new Error("must not book"); }, issuedVouchers: async () => [], refusal: quinbookOrderBooker.refusal, playersBookable: quinbookOrderBooker.playersBookable },
      log: { create: async () => void created++, update: async () => {}, get: async () => null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => (lookups++, null),
      playersQuotes: async () => (lookups++, {}),
      newId: () => "s",
    });
    const r = await svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ type: "players", bookingRef: "qb-999-9", add: 1, priceCents: 100 }], readerId: "r" });
    expect(r).toEqual({ ok: false, error: "not_bookable", reason: "players_not_bookable" });
    expect(lookups).toBe(0);
    expect(created).toBe(0);
  });
});
