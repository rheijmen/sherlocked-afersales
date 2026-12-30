import { allowsGiveaway, CATEGORIES, ROOMS, TAX_GROUP_RATES, TEST_SKUS, type AppCategory } from "@/config/app";
import type { QuinbookStockItem, QuinbookStockResponse } from "@/lib/quinbook/types";
import type { Catalogue, Product, RoomPriceRow, Variant } from "./types";

// Pure: Quinbook GET /v1/stock/{lang} response -> app catalogue. No I/O, fully unit-tested.

/** Size order for display. Anything after the last " | " that matches one of these is a size. */
export const SIZE_ORDER = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL", "4XL", "ONE SIZE"];

export const toCents = (eur: number | null | undefined): number => Math.round((eur ?? 0) * 100);

/** Quinbook names carry markup ("Mary's Dream Journal<BR>special price"). */
/** "Aftersale Clothing" / "After Sales Clothing" -> "clothing". Other names only lower-cased. */
export function stripAftersale(name: string): string {
  return name.trim().toLowerCase().replace(/^after\s*-?\s*sales?\s+(?=[a-z])/, "");
}

export function cleanName(raw: string): { name: string; subtitle: string | null } {
  const parts = raw
    .split(/<br\s*\/?>/i)
    .map((p) =>
      p
        .replace(/<[^>]*>/g, "")
        .replace(/&nbsp;/g, " ")
        .replace(/&amp;/g, "&")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean)
    // "special price" is a Quinbook POS label, not product info.
    .filter((p) => !/^special price$/i.test(p));
  return { name: parts[0] ?? raw.trim(), subtitle: parts.slice(1).join(" · ") || null };
}

/**
 * Clothing naming convention in Quinbook (orchestrator, 2026-12-08): every size or colour is its
 * own item named "<main article> | <variant>", e.g. "Sweater Red with gold | M", "Hat | Black".
 * The app groups on the text before the first " | ".
 */
export function splitVariant(name: string): { base: string; variant: string | null } {
  const i = name.indexOf(" | ");
  if (i <= 0) return { base: name, variant: null };
  const variant = name.slice(i + 3).trim();
  return variant ? { base: name.slice(0, i).trim(), variant } : { base: name, variant: null };
}

/** Known sizes first in size order, then other variants (colours) in Quinbook order. */
const sizeRank = (s: string | null) => {
  if (s === null) return -1;
  const i = SIZE_ORDER.indexOf(s.toUpperCase());
  return i === -1 ? SIZE_ORDER.length : i;
};

export const isSize = (v: string | null) => v !== null && SIZE_ORDER.includes(v.toUpperCase());

function categoryIdsOf(item: QuinbookStockItem): number[] {
  return (item.categoryIds ?? "")
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isFinite(n) && n > 0);
}

function sortIn(item: QuinbookStockItem, categoryId: number): number {
  for (const pair of (item.categorySorts ?? "").split(",")) {
    const [c, s] = pair.split(":").map((x) => Number(x));
    if (c === categoryId && Number.isFinite(s)) return s;
  }
  return item.sort ?? 0;
}

/** Quinbook's "no image" placeholder (stockitem_empty.png) counts as no image. */
export function imageOf(item: Pick<QuinbookStockItem, "imageMediumUrl">): string | null {
  const u = item.imageMediumUrl;
  return u && !/stockitem_empty/i.test(u) ? u : null;
}

function toVariant(item: QuinbookStockItem, size: string | null, voucher: boolean): Variant {
  return {
    imageUrl: imageOf(item),
    itemId: item.iStockItem,
    sku: item.iSku,
    size,
    priceCents: toCents(item.price),
    creditCents: voucher ? toCents(item.digitalValue) : null,
    stock: voucher || !item.hasStock ? null : (item.totalStock ?? 0),
    taxRate: taxRateOf(item),
  };
}

/** VAT % from the tax group; Quinbook's own taxrate only when it is a real (non-zero) value; else null. */
export function taxRateOf(item: Pick<QuinbookStockItem, "iTaxgroup" | "taxrate">): number | null {
  const mapped = item.iTaxgroup == null ? undefined : TAX_GROUP_RATES[item.iTaxgroup];
  if (mapped !== undefined) return mapped;
  return item.taxrate > 0 ? item.taxrate : null;
}

const isVoucher = (i: QuinbookStockItem) => i.type === "DIGITAL" && i.digitalType === "COUPON";

/** Room prices for the "room prices" modal, from voucher items "<Room> | N players | Weekdays|All Days". */
export function buildRoomPrices(items: QuinbookStockItem[]): RoomPriceRow[] {
  const re = new RegExp(`^(${ROOMS.join("|")})\\s*\\|\\s*(\\d+(?:-\\d+)?)\\s*players?\\s*\\|\\s*(weekdays|all days)$`, "i");
  const rows = new Map<string, RoomPriceRow & { ids: { wd: number; ad: number } }>();
  for (const i of items) {
    if (i.deletedAt || !isVoucher(i)) continue;
    const m = cleanName(i.name).name.match(re);
    if (!m) continue;
    const room = ROOMS.find((r) => r.toLowerCase() === m[1].toLowerCase())!;
    const key = `${room}|${m[2]}`;
    const row = rows.get(key) ?? { room, players: m[2], weekdaysCents: null, allDaysCents: null, ids: { wd: 0, ad: 0 } };
    const cents = toCents(i.digitalValue);
    // Several items can describe the same row; the newest item (highest id) wins.
    if (/weekdays/i.test(m[3]) && i.iStockItem > row.ids.wd) {
      row.weekdaysCents = cents;
      row.ids.wd = i.iStockItem;
    } else if (/all days/i.test(m[3]) && i.iStockItem > row.ids.ad) {
      row.allDaysCents = cents;
      row.ids.ad = i.iStockItem;
    }
    rows.set(key, row);
  }
  const roomRank = (r: string) => ROOMS.indexOf(r as (typeof ROOMS)[number]);
  return [...rows.values()]
    .map(({ ids: _ids, ...r }) => r)
    .sort((a, b) => roomRank(a.room) - roomRank(b.room) || parseInt(a.players) - parseInt(b.players));
}

export function buildCatalogue(
  stock: QuinbookStockResponse,
  opts: { source: "demo" | "live"; now?: Date; categories?: AppCategory[]; testSkus?: number[] },
): Catalogue {
  const categories = opts.categories ?? CATEGORIES;
  const warnings: string[] = [];
  // Quinbook names carry an "Aftersale" prefix ("Aftersale Clothing"; Rik, 2026-12-08) that the app
  // drops: a category matches on its name with or without that prefix.
  const byName = new Map<string, QuinbookStockResponse["categories"][number]>();
  for (const c of stock.categories) {
    byName.set(c.name.trim().toLowerCase(), c);
    byName.set(stripAftersale(c.name), c);
  }
  const products: Product[] = [];

  for (const cat of categories) {
    if (cat.flow) continue; // flows (Players) have no items of their own
    const qbCats = [...new Set(cat.quinbook.map((n) => byName.get(n.toLowerCase())).filter((c) => !!c))];
    // Test items by iSku, whatever their Quinbook category (TEST_SKUS; Test is shown to test hosts only).
    const pinned = new Set(cat.id === "test" ? (opts.testSkus ?? TEST_SKUS) : []);
    if (!qbCats.length) {
      warnings.push(`App category "${cat.name}": none of the Quinbook categories ${cat.quinbook.map((n) => `"${n}"`).join(", ")} exist`);
      if (!pinned.size) continue;
    }
    const qbIds = new Set(qbCats.map((c) => c.iStockCategory));
    const items = stock.items.filter(
      (i) =>
        !i.deletedAt &&
        i.visibleOffline &&
        // Free-amount vouchers are not sold in the app (Rik, 2026-12-08: six fixed items only).
        i.digitalType !== "VARIABLE" &&
        // An item is listed under every app category it belongs to (Tote bag in Clothing and Shop;
        // Rik, 2026-12-09). Same item, same stock, same iSku: the cart keys lines by item id.
        (categoryIdsOf(i).some((id) => qbIds.has(id)) || pinned.has(i.iSku)),
    );
    const groups = new Map<string, Product>();
    for (const item of items) {
      const voucher = isVoucher(item);
      const { name, subtitle } = cleanName(item.name);
      const { base, variant: size } = cat.sized && !voucher ? splitVariant(name) : { base: name, variant: null };
      const sort = Math.min(Number.MAX_SAFE_INTEGER, ...categoryIdsOf(item).filter((id) => qbIds.has(id)).map((id) => sortIn(item, id)));
      const key = size ? `group:${cat.id}:${base.toLowerCase()}` : `item:${cat.id}:${item.iStockItem}`;
      const existing = groups.get(key);
      if (existing) {
        existing.variants.push(toVariant(item, size, voucher));
        existing.sort = Math.min(existing.sort, sort);
        existing.imageUrl ??= imageOf(item);
        continue;
      }
      groups.set(key, {
        id: key,
        category: cat.id,
        kind: voucher ? "voucher" : "merch",
        name: base,
        subtitle,
        imageUrl: imageOf(item),
        sort,
        sized: !!size,
        variants: [toVariant(item, size, voucher)],
        giveaway: !voucher && allowsGiveaway(base),
      });
    }
    for (const p of groups.values()) {
      // Stable sort keeps Quinbook order among non-size variants.
      p.variants.sort((a, b) => sizeRank(a.size) - sizeRank(b.size));
      products.push(p);
    }
  }

  const catRank = (id: string) => categories.findIndex((c) => c.id === id);
  products.sort(
    (a, b) =>
      catRank(a.category) - catRank(b.category) ||
      // Vouchers by credit, everything else by Quinbook sort then name.
      (a.kind === "voucher" && b.kind === "voucher" ? (a.variants[0].creditCents ?? 0) - (b.variants[0].creditCents ?? 0) : 0) ||
      a.sort - b.sort ||
      a.name.localeCompare(b.name),
  );

  // Free-amount items live outside the app categories; found by exact name.
  const freeSku = (rate: 9 | 21) =>
    stock.items.find((i) => !i.deletedAt && cleanName(i.name).name.toLowerCase() === `vrij bedrag ${rate}%`)?.iSku ?? null;
  const freeAmountSkus = { 9: freeSku(9), 21: freeSku(21) };
  if (opts.source === "live" && (!freeAmountSkus[9] || !freeAmountSkus[21]))
    warnings.push('Quinbook items "Vrij bedrag 9%" / "Vrij bedrag 21%" not found: free amounts cannot be booked live');

  return {
    generatedAt: (opts.now ?? new Date()).toISOString(),
    source: opts.source,
    products,
    roomPrices: buildRoomPrices(stock.items),
    warnings,
    freeAmountSkus,
  };
}
