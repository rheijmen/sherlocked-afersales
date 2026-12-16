import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { quoteCart } from "@/lib/order/quote";
import { weekendFromSkuName } from "@/lib/players";

const cat = buildCatalogue(demoStock(), { source: "demo" });
const host = HOSTS.find((h) => !h.test)!;
const testHost = HOSTS.find((h) => h.test)!;
const byName = (n: string) => cat.products.find((p) => p.name === n)!;
const v150 = cat.products.find((p) => p.variants[0].creditCents === 15000)!.variants[0];
const sweaterM = byName("Premium Sweater").variants.find((v) => v.size === "M")!;
const sweaterXL = byName("Sweater Red with black").variants.find((v) => v.size === "XL")!; // stock 0
const testVoucher = cat.products.find((p) => p.category === "test")!.variants[0];

describe("quoteCart", () => {
  it("accepts a valid cart and totals in cents", () => {
    const q = quoteCart(cat, [{ itemId: v150.itemId, qty: 2, priceCents: 12750 }, { itemId: sweaterM.itemId, qty: 1, priceCents: 6500 }], host);
    expect(q.ok).toBe(true);
    expect(q.totalCents).toBe(2 * 12750 + 6500);
    expect(q.hasVoucher).toBe(true);
  });

  it("flags a price that changed since the tablet cached the catalogue", () => {
    const q = quoteCart(cat, [{ itemId: v150.itemId, qty: 1, priceCents: 12000 }], host);
    expect(q.ok).toBe(false);
    expect(q.problems).toEqual([{ key: `item:${v150.itemId}`, reason: "price_changed", priceCents: 12750 }]);
  });

  it("flags out-of-stock and insufficient stock (merged duplicate lines)", () => {
    expect(quoteCart(cat, [{ itemId: sweaterXL.itemId, qty: 1, priceCents: 5500 }], host).problems[0].reason).toBe("out_of_stock");
    const q = quoteCart(cat, [{ itemId: sweaterM.itemId, qty: 20, priceCents: 6500 }, { itemId: sweaterM.itemId, qty: 5, priceCents: 6500 }], host);
    expect(q.problems).toEqual([{ key: `item:${sweaterM.itemId}`, reason: "insufficient_stock", available: 22 }]);
  });

  it("never limits vouchers by stock", () => {
    expect(quoteCart(cat, [{ itemId: v150.itemId, qty: 30, priceCents: 12750 }], host).ok).toBe(true);
  });

  it("rejects unknown items and bad quantities", () => {
    expect(quoteCart(cat, [{ itemId: 1, qty: 1, priceCents: 100 }], host).problems[0].reason).toBe("not_found");
    expect(quoteCart(cat, [{ itemId: v150.itemId, qty: 0, priceCents: 12750 }], host).problems[0].reason).toBe("invalid_qty");
    expect(quoteCart(cat, [], host).errors).toEqual(["empty"]);
  });

  it("lets only a test host sell TEST items", () => {
    expect(quoteCart(cat, [{ itemId: testVoucher.itemId, qty: 1, priceCents: 100 }], host).problems[0].reason).toBe("not_allowed");
    expect(quoteCart(cat, [{ itemId: testVoucher.itemId, qty: 1, priceCents: 100 }], testHost).ok).toBe(true);
  });
});

describe("weekendFromSkuName", () => {
  it("uses the booking sku, not the weekday", () => {
    expect(weekendFromSkuName("Weekdays")).toBe(false);
    expect(weekendFromSkuName("Weekends")).toBe(true);
    expect(weekendFromSkuName("Holidays")).toBe(true);
    expect(weekendFromSkuName(null)).toBe(false);
  });
});

describe("quoteCart: players", () => {
  const vault4 = { ref: "b1", room: "The Vault", start: "", when: "done" as const, shortName: "S V.", maskedEmail: "x", players: 4, weekend: false };
  const fog = { ...vault4, ref: "b2", room: "Sherlock's Brain Fog" };
  const line = (add: number, priceCents: number, bookingRef = "b1") => ({ type: "players" as const, bookingRef, add, priceCents });

  it("charges the room price difference (Vault 4 -> 6 weekday: 219 - 199)", () => {
    const q = quoteCart(cat, [line(2, 2000)], host, { b1: vault4 });
    expect(q.ok).toBe(true);
    expect(q.lines[0]).toMatchObject({ kind: "players", priceCents: 2000, booking: { room: "The Vault", from: 4, to: 6 } });
  });

  it("uses the all-days column at the weekend (209 -> 219)", () => {
    expect(quoteCart(cat, [line(1, 1000)], host, { b1: { ...vault4, weekend: true } }).ok).toBe(true);
  });

  it("caps at the room maximum, flags unknown bookings and rooms without prices", () => {
    expect(quoteCart(cat, [line(4, 0)], host, { b1: vault4 }).problems[0]).toMatchObject({ reason: "players_over_max", max: 7 });
    expect(quoteCart(cat, [line(1, 1000, "zz")], host, {}).problems[0].reason).toBe("booking_not_found");
    expect(quoteCart(cat, [line(1, 1000, "b2")], host, { b2: fog }).problems[0].reason).toBe("players_no_price");
  });

  it("flags a stale players price", () => {
    expect(quoteCart(cat, [line(1, 500)], host, { b1: vault4 }).problems[0]).toEqual({ key: "players:b1", reason: "price_changed", priceCents: 1000 });
  });
});

describe("quoteCart: vrij bedrag", () => {
  const free = (o: Partial<{ amountCents: number; vat: 9 | 21; note: string }> = {}) => ({ type: "free" as const, id: "f1", amountCents: 2500, vat: 9 as const, note: "boeking 12 dec", ...o });
  it("accepts a valid free amount with the Quinbook sku for its VAT rate", () => {
    const q = quoteCart(cat, [free()], host);
    expect(q.ok).toBe(true);
    expect(q.lines[0]).toMatchObject({ kind: "free", priceCents: 2500, taxRate: 9, note: "boeking 12 dec" });
    expect(q.lines[0].sku).toBe(cat.freeAmountSkus![9]);
    expect(quoteCart(cat, [free({ vat: 21 })], host).lines[0].sku).toBe(cat.freeAmountSkus![21]);
  });
  it("needs at least EUR 1.00, 9% or 21%, and a note of 3+ characters", () => {
    expect(quoteCart(cat, [free({ amountCents: 99 })], host).problems[0]).toMatchObject({ reason: "free_invalid", field: "amount" });
    expect(quoteCart(cat, [free({ vat: 6 as 9 })], host).problems[0]).toMatchObject({ reason: "free_invalid", field: "vat" });
    expect(quoteCart(cat, [free({ note: " a " })], host).problems[0]).toMatchObject({ reason: "free_invalid", field: "note" });
  });
});

describe("quoteCart: live players quote", () => {
  const b = { ref: "qb-1-2", room: "The Vault", start: "", when: "done" as const, shortName: "x", maskedEmail: "x", players: 4, weekend: false };
  it("uses Quinbook's calculate when given; a EUR 0 delta goes to the no-payment path", () => {
    const q = quoteCart(cat, [{ type: "players", bookingRef: "qb-1-2", add: 1, priceCents: 0 }], host, { "qb-1-2": b }, {
      "qb-1-2:1": { ok: true, currentCents: 20000, newCents: 19000, diffCents: 0, max: 7 },
    });
    // A zero delta (floored) never goes through the cart: it is committed via "Geen bijbetaling".
    expect(q.problems).toEqual([{ key: "players:qb-1-2", reason: "players_no_payment" }]);
  });
  it("refuses EUR 0.01-0.99 (below the card minimum, no rounding up)", () => {
    const q = quoteCart(cat, [{ type: "players", bookingRef: "qb-1-2", add: 1, priceCents: 50 }], host, { "qb-1-2": b }, {
      "qb-1-2:1": { ok: true, currentCents: 20000, newCents: 20050, diffCents: 50, max: 7 },
    });
    expect(q.problems).toEqual([{ key: "players:qb-1-2", reason: "players_below_card_minimum", priceCents: 50 }]);
  });
  it("reports an unavailable live price", () => {
    const q = quoteCart(cat, [{ type: "players", bookingRef: "qb-1-2", add: 1, priceCents: 1000 }], host, { "qb-1-2": b }, {
      "qb-1-2:1": { ok: false, reason: "unavailable", max: null, message: "uit" },
    });
    expect(q.problems[0]).toEqual({ key: "players:qb-1-2", reason: "players_unavailable", message: "uit" });
  });
});

describe("item in two categories", () => {
  it("merges Tote bag lines tapped from Clothing and Shop into one line", () => {
    const cat = buildCatalogue(demoStock(), { source: "demo" });
    const tote = cat.products.find((p) => p.name === "Tote bag")!.variants[0];
    const host = HOSTS.find((h) => !h.test)!;
    const q = quoteCart(cat, [{ itemId: tote.itemId, qty: 1, priceCents: 1000 }, { itemId: tote.itemId, qty: 2, priceCents: 1000 }], host);
    expect(q.problems).toEqual([]);
    expect(q.lines).toHaveLength(1);
    expect(q.lines[0].qty).toBe(3);
  });
});

describe("free amount cap", () => {
  it("refuses a second free line in one cart", () => {
    const cat = buildCatalogue(demoStock(), { source: "demo" });
    const host = HOSTS.find((h) => !h.test)!;
    const q = quoteCart(
      cat,
      [
        { type: "free", id: "a", amountCents: 15000, vat: 9, note: "TEST a" },
        { type: "free", id: "b", amountCents: 250, vat: 21, note: "TEST b" },
      ],
      host,
    );
    expect(q.problems).toEqual([{ key: "free:b", reason: "free_invalid", field: "count" }]);
  });
});

describe("giveaway quote", () => {
  const cat = buildCatalogue(demoStock(), { source: "demo" });
  const host = HOSTS.find((h) => !h.test)!;
  const tote = cat.products.find((p) => p.name === "Tote bag")!;
  const sweater = cat.products.find((p) => p.sized && !p.giveaway)!.variants.find((v) => (v.stock ?? 0) > 0)!;
  it("marks only GIVEAWAY_ITEMS as giveaway-able", () => {
    expect(cat.products.filter((p) => p.giveaway).map((p) => p.name)).toEqual(["Tote bag", "Tote bag"]);
  });
  it("gives a giveaway-only cart noPayment and no card-minimum error", () => {
    const q = quoteCart(cat, [{ itemId: tote.variants[0].itemId, qty: 1, priceCents: 0, giveaway: true }], host);
    expect(q).toMatchObject({ ok: true, totalCents: 0, noPayment: true, errors: [] });
  });
  it("refuses a giveaway of an item that is not on the list", () => {
    const q = quoteCart(cat, [{ itemId: sweater.itemId, qty: 1, priceCents: 0, giveaway: true }], host);
    expect(q.problems[0]).toMatchObject({ reason: "not_allowed" });
  });
  it("checks sold + given-away units against one stock", () => {
    const stock = tote.variants[0].stock!;
    const q = quoteCart(
      cat,
      [
        { itemId: tote.variants[0].itemId, qty: stock, priceCents: 1000 },
        { itemId: tote.variants[0].itemId, qty: 1, priceCents: 0, giveaway: true },
      ],
      host,
    );
    expect(q.problems.some((p) => p.reason === "insufficient_stock")).toBe(true);
  });
});

describe("VAT per tax group at sale start (2026-12-10)", () => {
  it("demo vouchers 9%, clothing 21%", () => {
    expect(v150.taxRate).toBe(9);
    expect(sweaterM.taxRate).toBe(21);
  });
  it("refuses an item with an unknown tax group before payment", () => {
    const odd = structuredClone(cat);
    const v = odd.products.find((p) => p.name === "Premium Sweater")!.variants.find((x) => x.size === "M")!;
    v.taxRate = null;
    const err = console.error;
    const logged: string[] = [];
    console.error = (m: string) => void logged.push(m);
    const q = quoteCart(odd, [{ itemId: v.itemId, qty: 1, priceCents: v.priceCents }], host);
    console.error = err;
    expect(q.ok).toBe(false);
    expect(q.problems.map((p) => p.reason)).toContain("tax_unknown");
    expect(logged.join(" ")).toMatch(/unknown Quinbook tax group for item \d+/);
  });
});

describe("Tote bag reports under the tab it was sold from (Rik, 2026-12-10)", () => {
  const tote = cat.products.find((p) => p.name.toLowerCase().startsWith("tote bag") && p.category === "clothing")!.variants[0];
  it.each([
    ["clothing", "clothing"],
    ["shop", "shop"],
    [undefined, "clothing"], // no tab sent (old tablet): first match
  ])("tab %s -> %s", (tab, expected) => {
    const q = quoteCart(cat, [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents, ...(tab ? { category: tab } : {}) }], host);
    expect(q.ok).toBe(true);
    expect(q.lines[0].category).toBe(expected);
  });
});

describe("quoteCart: test host limits (security review 2026-12-15)", () => {
  const merch = cat.products.find((p) => p.kind === "merch" && p.category !== "test")!.variants[0];
  const voucher = cat.products.find((p) => p.kind === "voucher" && p.category !== "test")!.variants[0];
  it("refuses real merch, real vouchers, free amounts and players for the test host", () => {
    expect(quoteCart(cat, [{ itemId: merch.itemId, qty: 1, priceCents: merch.priceCents }], testHost).problems[0].reason).toBe("not_allowed");
    expect(quoteCart(cat, [{ itemId: voucher.itemId, qty: 1, priceCents: voucher.priceCents }], testHost).problems[0].reason).toBe("not_allowed");
    expect(quoteCart(cat, [{ type: "free", id: "f", amountCents: 500, vat: 21, note: "test test" }], testHost).problems[0].reason).toBe("not_allowed");
    expect(quoteCart(cat, [{ type: "players", bookingRef: "b1", add: 1, priceCents: 100 }], testHost).problems[0].reason).toBe("not_allowed");
  });
  it("still lets the test host give away a giveaway item", () => {
    const g = cat.products.find((p) => p.giveaway)?.variants[0];
    if (!g) return;
    const q = quoteCart(cat, [{ itemId: g.itemId, qty: 1, priceCents: 0, giveaway: true }], testHost);
    expect(q.problems.filter((p) => p.reason === "not_allowed")).toEqual([]);
  });
});

describe("quoteCart: test host and pickup (stream/app)", () => {
  it("the test host cannot pay an online order", () => {
    const q = quoteCart(cat, [{ type: "pickup", iOrder: 11906599, priceCents: 100 }], testHost, {}, {}, { 11906599: { openCents: 100 } as never }, true);
    expect(q.problems[0].reason).toBe("not_allowed");
  });
});
