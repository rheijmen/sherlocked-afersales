import { describe, expect, it } from "vitest";
import { buildCatalogue, buildRoomPrices, cleanName, splitVariant, stripAftersale } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import type { QuinbookStockItem, QuinbookStockResponse } from "@/lib/quinbook/types";

const base: Omit<QuinbookStockItem, "iStockItem" | "iSku" | "name" | "price"> = {
  type: "PHYSICAL", digitalType: "GENERIC", digitalValue: null, taxrate: 21, iTaxgroup: 14214, totalStock: 5, minStock: 1,
  hasStock: true, visibleOffline: true, visibleOnline: true, deletedAt: null, categoryIds: "1", categorySorts: "1:0", sort: 0,
  imageSmallUrl: null, imageMediumUrl: null, imageFullUrl: null,
};
let id = 1;
const it_ = (p: Partial<QuinbookStockItem> & { name: string; price: number }): QuinbookStockItem => ({ ...base, iStockItem: id, iSku: 1000 + id++, ...p });

describe("cleanName", () => {
  it("splits Quinbook <BR> markup and drops 'special price'", () => {
    expect(cleanName("Mary's Dream Journal<BR>special price")).toEqual({ name: "Mary's Dream Journal", subtitle: null });
    expect(cleanName("The Emerald Flame<br/>Home mystery")).toEqual({ name: "The Emerald Flame", subtitle: "Home mystery" });
    expect(cleanName("  Tote &amp; bag ")).toEqual({ name: "Tote & bag", subtitle: null });
  });
});

describe("splitVariant", () => {
  it("splits '<main article> | <variant>' on the first pipe", () => {
    expect(splitVariant("Sweater Red with gold | M")).toEqual({ base: "Sweater Red with gold", variant: "M" });
    expect(splitVariant("Hat | Black")).toEqual({ base: "Hat", variant: "Black" });
    expect(splitVariant("Tote bag")).toEqual({ base: "Tote bag", variant: null });
  });
});

describe("buildCatalogue", () => {
  const stock: QuinbookStockResponse = {
    categories: [
      { iStockCategory: 1, name: "Clothing", sort: 0, visibleOffline: true },
      { iStockCategory: 2, name: "Vouchers", sort: 0, visibleOffline: true },
    ],
    items: [
      it_({ name: "Sweater | L", price: 65, totalStock: 2 }),
      it_({ name: "Sweater | S", price: 65, totalStock: 0 }),
      it_({ name: "Sweater | M", price: 65, totalStock: 7, imageMediumUrl: "https://cdn.quinbook.com/x.jpg" }),
      it_({ name: "Tote bag", price: 10, totalStock: 50 }),
      it_({ name: "Hat | Blue", price: 25, totalStock: 4 }),
      it_({ name: "Hat | Black", price: 25, totalStock: 0 }),
      it_({ name: "Sweater | XXL", price: 65, totalStock: 1 }),
      it_({ name: "Sweater | XS", price: 65, totalStock: 1 }),
      it_({ name: "Hidden", price: 1, visibleOffline: false }),
      it_({ name: "Gone", price: 1, deletedAt: "2026-01-01" }),
      it_({ name: "Elsewhere", price: 1, categoryIds: "99" }),
      it_({ name: "Gift Card<BR>Custom Amount", price: 0, categoryIds: "2", type: "DIGITAL", digitalType: "VARIABLE" }),
      it_({ name: "Voucher €150", price: 127.5, categoryIds: "2", type: "DIGITAL", digitalType: "COUPON", digitalValue: 150, hasStock: false, totalStock: -40, taxrate: 9 }),
      it_({ name: "Voucher €100", price: 85, categoryIds: "2", type: "DIGITAL", digitalType: "COUPON", digitalValue: 100, hasStock: false, totalStock: -3, taxrate: 9 }),
    ],
  };
  const c = buildCatalogue(stock, { source: "live", now: new Date("2026-12-08T12:00:00Z") });

  it("groups sizes into one product, ordered XS to XXL", () => {
    const sweater = c.products.find((p) => p.name === "Sweater")!;
    expect(sweater.sized).toBe(true);
    expect(sweater.variants.map((v) => v.size)).toEqual(["XS", "S", "M", "L", "XXL"]);
    expect(sweater.variants.map((v) => v.stock)).toEqual([1, 0, 7, 2, 1]);
    expect(sweater.imageUrl).toBe("https://cdn.quinbook.com/x.jpg");
  });

  it("groups colour variants too, in Quinbook order", () => {
    const hat = c.products.find((p) => p.name === "Hat")!;
    expect(hat.variants.map((v) => [v.size, v.stock])).toEqual([["Blue", 4], ["Black", 0]]);
  });

  it("keeps vouchers with credit and price as separate numbers, no stock", () => {
    const vouchers = c.products.filter((p) => p.category === "vouchers");
    expect(vouchers.map((p) => [p.variants[0].creditCents, p.variants[0].priceCents, p.variants[0].stock])).toEqual([
      [10000, 8500, null],
      [15000, 12750, null],
    ]);
    expect(vouchers.every((p) => p.kind === "voucher")).toBe(true);
  });

  it("skips hidden, deleted, uncategorised and free-amount items", () => {
    const names = c.products.map((p) => p.name);
    expect(names).not.toContain("Gift Card");
    expect(names).not.toContain("Hidden");
    expect(names).not.toContain("Gone");
    expect(names).not.toContain("Elsewhere");
  });

  it("orders vouchers first, then clothing", () => {
    expect(c.products[0].category).toBe("vouchers");
    expect(c.products.at(-1)!.category).toBe("clothing");
  });

  it("warns about configured categories that do not exist in Quinbook", () => {
    expect(c.warnings.some((w) => w.includes('"Shop"'))).toBe(true);
  });
});

describe("buildRoomPrices", () => {
  it("reads '<Room> | N players | Weekdays/All Days' voucher items, newest wins", () => {
    const v = (name: string, value: number, iStockItem: number): QuinbookStockItem =>
      ({ ...base, iStockItem, iSku: iStockItem, name, price: value, type: "DIGITAL", digitalType: "COUPON", digitalValue: value }) as QuinbookStockItem;
    const rows = buildRoomPrices([
      v("The Vault | 5 players | Weekdays", 209, 10),
      v("The Vault | 5 players | All Days", 219, 11),
      v("The Vault | 5 players | Weekdays", 210, 12),
      v("15% The Vault | 5 players | Weekdays", 177, 13),
      v("The Architect | 2 players | All Days", 159, 14),
    ]);
    // Fixed room order (Rik, 2026-12-08): The Architect before The Vault.
    expect(rows).toEqual([
      { room: "The Architect", players: "2", weekdaysCents: null, allDaysCents: 15900 },
      { room: "The Vault", players: "5", weekdaysCents: 21000, allDaysCents: 21900 },
    ]);
  });
});

describe("demo catalogue", () => {
  it("shows four of the six voucher items at the desk (Rik, 2026-12-15); 125/225 are switched off in Quinbook", () => {
    const c = buildCatalogue(demoStock(), { source: "demo" });
    const v = c.products.filter((p) => p.category === "vouchers").map((p) => [p.variants[0].creditCents! / 100, p.variants[0].priceCents / 100]);
    // visibleOffline=false hides an item from the desk: the app follows Quinbook, no list of its own.
    expect(v).toEqual([[100, 85], [150, 127.5], [200, 170], [250, 212.5]]);
    expect(c.warnings).toEqual([]);
    expect(c.roomPrices.length).toBeGreaterThan(10);
  });
});

describe("Quinbook 'Aftersale' category prefix", () => {
  it("is dropped when matching, other names stay intact", () => {
    expect(stripAftersale("Aftersale Clothing")).toBe("clothing");
    expect(stripAftersale("After Sales Vouchers")).toBe("vouchers");
    expect(stripAftersale("Aftersale | Giftcards | Shop")).toBe("aftersale | giftcards | shop");
  });
  it("maps the live category names onto the app categories", () => {
    const stock = {
      categories: [
        { iStockCategory: 5542, name: "Aftersale Clothing", sort: 0, visibleOffline: true },
        { iStockCategory: 5545, name: "Aftersale Shop", sort: 0, visibleOffline: true },
        { iStockCategory: 5539, name: "Aftersale Vouchers", sort: 0, visibleOffline: true },
        { iStockCategory: 5548, name: "Aftersale Specials", sort: 0, visibleOffline: true },
        { iStockCategory: 4599, name: "Aftersale | Giftcards | Shop", sort: 0, visibleOffline: true },
      ],
      items: [
        { ...base, iStockItem: 1, iSku: 11, name: "Hat | Blue", price: 25, categoryIds: "5542", categorySorts: "5542:0" },
        { ...base, iStockItem: 2, iSku: 12, name: "Old sweater", price: 55, categoryIds: "4599", categorySorts: "4599:0" },
      ],
    };
    const c = buildCatalogue(stock, { source: "live" });
    expect(c.products.map((p) => [p.category, p.name])).toEqual([["clothing", "Hat"]]);
    expect(c.warnings.filter((w) => w.startsWith("App category"))).toEqual(['App category "Test": none of the Quinbook categories "Test", "Beurs app - Test" exist']);
  });
});

describe("item in several categories", () => {
  it("lists the Tote bag under Clothing and Shop as the same item", () => {
    const c = buildCatalogue(demoStock(), { source: "demo" });
    const totes = c.products.filter((p) => p.name === "Tote bag");
    expect(totes.map((p) => p.category).sort()).toEqual(["clothing", "shop"]);
    expect(new Set(totes.map((p) => p.variants[0].itemId)).size).toBe(1);
    expect(new Set(totes.map((p) => p.variants[0].sku)).size).toBe(1);
    expect(new Set(c.products.map((p) => p.id)).size).toBe(c.products.length);
  });
});

describe("images", () => {
  it("treats Quinbook's empty placeholder as no image", async () => {
    const { imageOf } = await import("@/lib/catalogue/build");
    expect(imageOf({ imageMediumUrl: "https://quinbook.com/Content/img/avatars/stockitem_empty.png" })).toBeNull();
    expect(imageOf({ imageMediumUrl: "https://cdn.quinbook.com/metadata/x.jpg" })).toBe("https://cdn.quinbook.com/metadata/x.jpg");
    expect(imageOf({ imageMediumUrl: null })).toBeNull();
  });
});

describe("hats renamed to 'Hat | Black' / 'Hat | Blue' (Rik, 2026-12-09)", () => {
  it("group into one Hat with two colours, each with its own code", () => {
    const stock = {
      categories: [{ iStockCategory: 5542, name: "Aftersale Clothing", sort: 0, visibleOffline: true }],
      items: [
        { ...base, iStockItem: 51325, iSku: 238759, name: "Hat | Black", price: 25, categoryIds: "5542", categorySorts: "5542:0" },
        { ...base, iStockItem: 51322, iSku: 238753, name: "Hat | Blue", price: 25, categoryIds: "5542", categorySorts: "5542:0" },
      ],
    };
    const hats = buildCatalogue(stock, { source: "live" }).products;
    expect(hats).toHaveLength(1);
    expect(hats[0]).toMatchObject({ name: "Hat", sized: true });
    expect(hats[0].variants.map((v) => [v.size, v.sku])).toEqual([["Black", 238759], ["Blue", 238753]]);
  });
});

describe("TEST_SKUS: pinned test items in Test for test hosts only (2026-12-10)", () => {
  const stock: QuinbookStockResponse = {
    categories: [{ iStockCategory: 5548, name: "Aftersale Specials", sort: 0 }] as never,
    items: [
      it_({ name: "TEST-VOUCHER", price: 1, iSku: 900001, categoryIds: null, categorySorts: null, hasStock: false, totalStock: 2, type: "DIGITAL", digitalType: "VOUCHER", digitalValue: 1, taxrate: 0, iTaxgroup: 13136 } as never),
      it_({ name: "Other uncategorised", price: 5, categoryIds: null, categorySorts: null }),
    ],
  } as never;
  const c = buildCatalogue(stock, { source: "live", testSkus: [900001] });
  it("production pins nothing since TEST-VOUCHER 238525 was deleted (2026-12-16)", async () => {
    const { TEST_SKUS } = await import("@/config/app");
    expect(TEST_SKUS).toEqual([]);
    expect(buildCatalogue(stock, { source: "live" }).products.some((p) => p.category === "test" && p.name === "TEST-VOUCHER")).toBe(false);
  });
  it("lists a pinned sku in Test even without a Quinbook category, and nothing else uncategorised", () => {
    const test = c.products.filter((p) => p.category === "test");
    expect(test.flatMap((p) => p.variants.map((v) => v.sku))).toEqual([900001]);
    expect(c.products.some((p) => p.name === "Other uncategorised")).toBe(false);
    expect(test[0].variants[0].stock).toBeNull(); // hasStock false: not limited
  });
  it("Test is visible to test hosts only", async () => {
    const { visibleCategories, TEST_HOST } = await import("@/config/app");
    expect(visibleCategories(TEST_HOST, "beurs").some((x) => x.id === "test")).toBe(true);
    expect(visibleCategories({ id: "l1nda-1", name: "Host" }, "beurs").some((x) => x.id === "test")).toBe(false);
  });
});

describe("VAT from the Quinbook tax group (2026-12-10)", () => {
  it("13136 is 9%; an unknown group is null, never 0", async () => {
    const { taxRateOf } = await import("@/lib/catalogue/build");
    expect(taxRateOf({ iTaxgroup: 13136, taxrate: 0 })).toBe(9);
    expect(taxRateOf({ iTaxgroup: 99999, taxrate: 0 })).toBeNull();
    expect(taxRateOf({ iTaxgroup: 99999, taxrate: 21 })).toBe(21);
  });
  it("OS line gets 900 bps for 9% and null for unknown", async () => {
    const { toOsRows } = await import("@/lib/order/os-log");
    const sale = {
      id: "s1", status: "pending", hostId: "l1nda-1", hostName: "Host", location: "beurs", testHost: false, createdAt: "2026-12-10T10:00:00Z", totalCents: 100,
      lines: [
        { key: "a", itemId: 1, sku: 1, kind: "merch", category: "shop", name: "Mug", size: null, qty: 1, priceCents: 100, taxRate: 9 },
        { key: "b", itemId: 2, sku: 2, kind: "merch", category: "shop", name: "Odd", size: null, qty: 1, priceCents: 0, taxRate: null },
      ],
    } as never;
    expect(toOsRows(sale).lines.map((l) => l.vat_rate_bps)).toEqual([900, null]);
  });
});

describe("tax group 14214 = 21% (Quinbook order evidence, 2026-12-10)", () => {
  it("maps Products to 21", async () => {
    const { taxRateOf } = await import("@/lib/catalogue/build");
    expect(taxRateOf({ iTaxgroup: 14214, taxrate: 0 })).toBe(21);
  });
});

describe("OS vat_rate_bps per line kind (os stream, 2026-12-10)", () => {
  it("900 vouchers, 2100 products, host choice for Vrij bedrag, 0 for a giveaway", async () => {
    const { toOsRows } = await import("@/lib/order/os-log");
    const l = (kind: string, taxRate: number | null, priceCents = 100) => ({ key: kind, itemId: 1, sku: 1, kind, category: "shop", name: kind, size: null, qty: 1, priceCents, taxRate, note: "x" });
    const sale = {
      id: "s2", status: "pending", hostId: "l1nda-1", hostName: "Host", location: "beurs", testHost: false, createdAt: "2026-12-10T10:00:00Z", totalCents: 300,
      lines: [l("voucher", 9), l("merch", 21), l("free", 21), { ...l("giveaway", 21, 0), key: "g" }],
    } as never;
    expect(toOsRows(sale).lines.map((x) => x.vat_rate_bps)).toEqual([900, 2100, 2100, 0]);
  });
});

describe("voucher cards (Rik, 2026-12-15)", () => {
  it("coverage text and 'most chosen' are keyed by credit, one per shown card", async () => {
    const { VOUCHER_CARDS } = await import("@/config/app");
    const c = buildCatalogue(demoStock(), { source: "demo" });
    const credits = c.products.filter((p) => p.category === "vouchers").map((p) => p.variants[0].creditCents!);
    for (const cr of credits) expect(VOUCHER_CARDS[cr]?.coverage[0]).toBeTruthy();
    expect(Object.entries(VOUCHER_CARDS).filter(([, v]) => v.mostChosen).map(([k]) => Number(k))).toEqual([20000]);
  });
});
