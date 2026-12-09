import { describe, expect, it } from "vitest";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { maxPlayers, playersDelta, quotePlayers, resolveRoomBounds } from "@/lib/players";
import { matchCartLine, pickRoomItem, PlayersError, type QbOrder } from "@/lib/quinbook/players-pure";

const rows = buildCatalogue(demoStock(), { source: "demo" }).roomPrices;

describe("room policy (same as the booking portal)", () => {
  it("Architect 2-6, Vault 4-7, Alchemist 4-6; others fall back to Quinbook bounds", () => {
    expect(resolveRoomBounds("The Architect")).toEqual({ min: 2, max: 6 });
    expect(resolveRoomBounds("The Vault")).toEqual({ min: 4, max: 7 });
    expect(resolveRoomBounds("The Alchemist")).toEqual({ min: 4, max: 6 });
    expect(resolveRoomBounds("Sherlock's Brain Fog")).toBeNull();
    expect(resolveRoomBounds("Sherlock's Brain Fog", { min: 2, max: 5 })).toEqual({ min: 2, max: 5 });
    expect(maxPlayers(rows, "The Vault")).toBe(7);
  });
  it("caps the table preview at the policy max", () => {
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
