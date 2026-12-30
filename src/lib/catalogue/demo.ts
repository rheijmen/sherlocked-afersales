import type { QuinbookStockItem, QuinbookStockResponse } from "@/lib/quinbook/types";

// Fake catalogue in the exact Quinbook response shape, so demo mode runs through the
// same builder as live data. Ids are in the 900000 range: they never match a real item.
// Products and stock follow the prototype (docs/prototype/host-app.html).

const CAT = { vouchers: 990001, clothing: 990002, shop: 990003, specials: 990004, test: 990005, rooms: 990006 };

let nextId = 900000;
function item(p: Partial<QuinbookStockItem> & { name: string; price: number; cat: number[] }): QuinbookStockItem {
  const id = nextId++;
  const { cat, ...rest } = p;
  return {
    iStockItem: id,
    iSku: id + 50000,
    type: "PHYSICAL",
    digitalType: "GENERIC",
    digitalValue: null,
    taxrate: 21,
    iTaxgroup: 14214,
    totalStock: 0,
    minStock: 1,
    hasStock: true,
    visibleOffline: true,
    visibleOnline: true,
    deletedAt: null,
    categoryIds: cat.join(","),
    categorySorts: cat.map((c) => `${c}:0`).join(","),
    sort: 0,
    imageSmallUrl: null,
    imageMediumUrl: null,
    imageFullUrl: null,
    ...rest,
  };
}

const voucher = (credit: number, price: number, name = `Voucher €${credit}`, cat = [CAT.vouchers], visibleOffline = true) =>
  item({ name, price, cat, type: "DIGITAL", digitalType: "COUPON", digitalValue: credit, taxrate: 9, iTaxgroup: 13136, hasStock: false, totalStock: -12, visibleOffline });

const sized = (base: string, price: number, stock: Record<string, number>, cat = [CAT.clothing]) =>
  Object.entries(stock).map(([size, n]) => item({ name: `${base} | ${size}`, price, cat, totalStock: n }));

const roomPrice = (room: string, players: number, wd: number, ad: number) => [
  item({ name: `${room} | ${players} players | Weekdays`, price: wd, cat: [CAT.rooms], type: "DIGITAL", digitalType: "COUPON", digitalValue: wd, visibleOffline: false }),
  item({ name: `${room} | ${players} players | All Days`, price: ad, cat: [CAT.rooms], type: "DIGITAL", digitalType: "COUPON", digitalValue: ad, visibleOffline: false }),
];

export function demoStock(): QuinbookStockResponse {
  nextId = 900000;
  const items: QuinbookStockItem[] = [
    // Six fixed voucher items (Rik, 2026-12-08): guest pays 85% of the credit.
    voucher(100, 85),
    // 125 and 225 stay in Quinbook but are not shown at the desk (Rik, 2026-12-15: four cards).
    voucher(125, 106.25, undefined, undefined, false),
    voucher(150, 127.5),
    voucher(200, 170),
    voucher(225, 191.25, undefined, undefined, false),
    voucher(250, 212.5),
    // Mirrors the SumUp POS catalogue (items export 2026-12-08), one Quinbook item per size.
    ...sized("Sweater Red with gold", 55, { XS: 0, S: 2, M: 3, L: 3, XL: 1, XXL: 0 }),
    ...sized("Sweater Red with black", 55, { XS: 1, S: 2, M: 2, L: 3, XL: 0, XXL: 0 }),
    ...sized("Sweater Green with white", 55, { XS: 0, S: 1, M: 3, L: 2, XL: 1, XXL: 1 }),
    ...sized("Sweater Blue with gold", 55, { XS: 0, S: 0, M: 0, L: 0, XL: 0, XXL: 0 }),
    ...sized("Premium Sweater", 65, { XS: 2, S: 8, M: 22, L: 20, XL: 10, XXL: 3 }),
    ...sized("T-shirt White", 29.95, { XS: 1, S: 3, M: 5, L: 5, XL: 2, XXL: 0 }),
    ...sized("T-shirt Blue", 29.95, { XS: 0, S: 4, M: 6, L: 6, XL: 3, XXL: 1 }),
    ...sized("Hat", 25, { Blue: 4, Black: 0 }),
    // One Quinbook item in two categories: shown in Clothing and Shop, one stock (Rik, 2026-12-09).
    item({ name: "Tote bag", price: 10, cat: [CAT.clothing, CAT.shop], totalStock: 50 }),
    item({ name: "The Emerald Flame<BR>Home mystery", price: 89, cat: [CAT.shop], totalStock: 30 }),
    item({ name: "The Medusa Report<BR>Home mystery", price: 54, cat: [CAT.shop], totalStock: 32 }),
    item({ name: "The Vandermist Dossier<BR>Home mystery", price: 54, cat: [CAT.shop], totalStock: 27 }),
    item({ name: "Mary's Dream Journal<BR>Book", price: 12.5, cat: [CAT.shop], totalStock: 14, taxrate: 9, iTaxgroup: 13136 }),
    item({ name: "Mug<BR>Sherlocked mug", price: 15, cat: [CAT.shop], totalStock: 0 }),
    item({ name: "Alchemist Candle<BR>Demo special", price: 24.5, cat: [CAT.specials], totalStock: 6 }),
    voucher(1, 1, "TEST-VOUCHER", [CAT.test]),
    // Free-amount items (in no app category; the price is set per line via manualAdjustment).
    item({ name: "Vrij bedrag 9%", price: 0, cat: [], taxrate: 9, iTaxgroup: 13136, hasStock: false }),
    item({ name: "Vrij bedrag 21%", price: 0, cat: [], taxrate: 21, iTaxgroup: 14214, hasStock: false }),
    ...roomPrice("The Architect", 2, 149, 159),
    ...roomPrice("The Architect", 3, 149, 159),
    ...roomPrice("The Architect", 4, 159, 169),
    ...roomPrice("The Architect", 5, 169, 179),
    ...roomPrice("The Architect", 6, 179, 189),
    ...roomPrice("The Vault", 4, 199, 209),
    ...roomPrice("The Vault", 5, 209, 219),
    ...roomPrice("The Vault", 6, 219, 229),
    ...roomPrice("The Vault", 7, 239, 249),
    ...roomPrice("The Alchemist", 3, 229, 239),
    ...roomPrice("The Alchemist", 4, 229, 239),
    ...roomPrice("The Alchemist", 5, 239, 249),
    ...roomPrice("The Alchemist", 6, 249, 259),
  ];
  return {
    items,
    categories: [
      { iStockCategory: CAT.vouchers, name: "Vouchers", sort: 0, visibleOffline: true },
      { iStockCategory: CAT.clothing, name: "Clothing", sort: 1, visibleOffline: true },
      { iStockCategory: CAT.shop, name: "Shop", sort: 2, visibleOffline: true },
      { iStockCategory: CAT.specials, name: "Specials", sort: 3, visibleOffline: true },
      { iStockCategory: CAT.test, name: "Test", sort: 4, visibleOffline: false },
      { iStockCategory: CAT.rooms, name: "Room vouchers", sort: 5, visibleOffline: false },
    ],
  };
}

export type DemoGuest = { name: string; email: string; room: string; startOffsetMin: number; when: "done" | "next"; players: number; skuName: "Weekdays" | "Weekends" };

// Fake guests (bookers) for the recipient and Players pickers in demo mode. No real guest data in the UI.
export const DEMO_GUESTS: DemoGuest[] = [
  { name: "Tom Willems", email: "t.willems@example.com", room: "The Architect", startOffsetMin: -60, when: "done", players: 3, skuName: "Weekdays" },
  { name: "Sanne Vermeulen", email: "sanne.vermeulen@example.com", room: "The Vault", startOffsetMin: -75, when: "done", players: 4, skuName: "Weekdays" },
  { name: "Julia Schneider", email: "julia.schneider@example.com", room: "The Alchemist", startOffsetMin: -90, when: "done", players: 5, skuName: "Weekends" },
  { name: "Mark de Boer", email: "markdeboer@example.com", room: "Sherlock's Brain Fog", startOffsetMin: -45, when: "done", players: 4, skuName: "Weekdays" },
  { name: "Lucas Martin", email: "lucas.martin@example.com", room: "The Architect", startOffsetMin: 45, when: "next", players: 2, skuName: "Weekdays" },
  { name: "Priya Nair", email: "priya.nair@example.com", room: "The Vault", startOffsetMin: 30, when: "next", players: 6, skuName: "Weekdays" },
  { name: "Emma Laurent", email: "emma.laurent@example.com", room: "The Alchemist", startOffsetMin: 15, when: "next", players: 4, skuName: "Weekdays" },
];
