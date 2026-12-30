import { describe, expect, it } from "vitest";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { DEMO_POOL_PRICES, roomPricesFromPools } from "@/lib/catalogue/room-prices";
import { maxPlayers, playersDelta, quotePlayers } from "@/lib/players";
import { matchCartLine, pickRoomItem, PlayersError, type QbOrder } from "@/lib/quinbook/players-pure";

const rows = buildCatalogue(demoStock(), { source: "demo" }).roomPrices;

// Quinbook's own price matrix (one row per player count), as the demo and preview use it.
const matrix = roomPricesFromPools(DEMO_POOL_PRICES);

describe("player maximum in the preview: from Quinbook's price rows, no copy in the app", () => {
  it("highest priced count per room", () => {
    expect(["The Architect", "The Vault", "The Alchemist", "Sherlock's Brain Fog"].map((r) => maxPlayers(matrix, r))).toEqual([6, 7, 6, 6]);
    expect(maxPlayers(rows, "The Vault")).toBe(7);
    expect(maxPlayers(rows, "Unknown room")).toBeNull();
  });
  it("an Alchemist booking of 2 can go to 3, and of 3 to 4", () => {
    expect(quotePlayers(matrix, { room: "The Alchemist", players: 2, weekend: false }, 1)).toMatchObject({ ok: true, diffCents: 0, max: 6 });
    expect(quotePlayers(matrix, { room: "The Alchemist", players: 3, weekend: false }, 1)).toMatchObject({ ok: true, diffCents: 1000, max: 6 });
  });
  it("up to the maximum, not over it", () => {
    expect(quotePlayers(matrix, { room: "The Alchemist", players: 5, weekend: false }, 1)).toMatchObject({ ok: true, max: 6 });
    expect(quotePlayers(matrix, { room: "The Alchemist", players: 6, weekend: false }, 1)).toMatchObject({ ok: false, reason: "over_max", max: 6 });
    expect(quotePlayers(rows, { room: "The Architect", players: 6, weekend: false }, 1)).toMatchObject({ ok: false, reason: "over_max", max: 6 });
  });
});

describe("playersDelta", () => {
  it("is new total minus paid, floored at 0 (discount-bleed guard)", () => {
    expect(playersDelta(21900, 19900)).toBe(2000);
    expect(playersDelta(-4756, 24)).toBe(0);
    expect(playersDelta(15000, 15900)).toBe(0);
  });
});

describe("pickRoomItem / matchCartLine", () => {
  const room = (iOrderItem: number, iSku: number, slotStart: string | null) => ({ iOrderItem, iSku, quantity: 4, slotStart });
  const single: QbOrder = { iOrder: 1, totalPayed: 199, items: [room(10, 500, "2026-12-08T14:00:00"), room(11, 900, null)] };
  const multi: QbOrder = { iOrder: 2, totalPayed: 400, items: [room(20, 500, "2026-12-08T14:00:00"), room(21, 600, "2026-12-08T15:00:00")] };
  it("single room: ignores add-on lines; multi room: needs the room named", () => {
    expect(pickRoomItem(single).iOrderItem).toBe(10);
    expect(() => pickRoomItem(multi)).toThrow(PlayersError);
    try {
      pickRoomItem(multi);
    } catch (e) {
      expect((e as PlayersError).code).toBe("MULTI_ITEM");
    }
    expect(pickRoomItem(multi, 21).iOrderItem).toBe(21);
    expect(() => pickRoomItem(multi, 99)).toThrow(/not part/);
  });
  it("matches the cart line by sku and slot, never blindly the first line", () => {
    const cart = [
      { iCartItem: 1, iSku: 900, quantity: 1, slotStart: null },
      { iCartItem: 2, iSku: 600, quantity: 4, slotStart: "2026-12-08T15:00:00" },
      { iCartItem: 3, iSku: 500, quantity: 4, slotStart: "2026-12-08T14:00:00" },
    ];
    expect(matchCartLine(cart, multi.items[0], false).iCartItem).toBe(3);
    expect(() => matchCartLine([{ iCartItem: 9, iSku: 1, quantity: 1, slotStart: null }], multi.items[0], false)).toThrow(/empty cart/);
  });
});
