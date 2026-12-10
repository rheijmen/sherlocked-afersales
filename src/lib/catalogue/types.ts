import type { AppCategoryId } from "@/config/app";

// The catalogue as the tablet sees it. Built server-side from Quinbook (or demo data),
// cached on the tablet, refreshed daily. Money is always in integer cents.

export type Variant = {
  /** Quinbook iStockItem. */
  itemId: number;
  /** Quinbook iSku: what goes in the cart (POST /v2/order/cart/items { iSku }). */
  sku: number;
  /** "M", "XL", ... for sized products; null otherwise. */
  size: string | null;
  priceCents: number;
  /** Voucher credit in cents (Quinbook digitalValue). Null for merch. */
  creditCents: number | null;
  /** Units in stock; null = stock not tracked (unlimited, e.g. vouchers). */
  stock: number | null;
  /** VAT %; null = unknown tax group (never shown as 0). */
  taxRate: number | null;
  /** Quinbook imageMediumUrl of this item (each size is its own item); null if none. */
  imageUrl?: string | null;
};

export type Product = {
  id: string;
  category: AppCategoryId;
  kind: "voucher" | "merch";
  name: string;
  subtitle: string | null;
  imageUrl: string | null;
  sort: number;
  sized: boolean;
  variants: Variant[];
  /** May also be given away for free (GIVEAWAY_ITEMS). */
  giveaway?: boolean;
};

export type RoomPriceRow = {
  room: string;
  players: string;
  weekdaysCents: number | null;
  allDaysCents: number | null;
};

export type Catalogue = {
  generatedAt: string;
  source: "demo" | "live";
  products: Product[];
  roomPrices: RoomPriceRow[];
  /** Non-fatal problems (e.g. a configured Quinbook category that does not exist). */
  warnings: string[];
  /** iSku of the Quinbook items "Vrij bedrag 9%" / "Vrij bedrag 21%" (Rik creates them); null if missing. */
  freeAmountSkus?: { 9: number | null; 21: number | null };
};

export function availableStock(v: Variant): number {
  return v.stock === null ? Number.POSITIVE_INFINITY : Math.max(0, v.stock);
}

export function productInStock(p: Product): boolean {
  return p.variants.some((v) => availableStock(v) > 0);
}

/**
 * One Quinbook item can sit in several app categories (Tote bag in Clothing and Shop; Rik, 2026-12-09),
 * so several products can hold the same variant. `where` picks among them; the first match wins.
 */
export function findVariant(
  c: Catalogue,
  itemId: number,
  where: (p: Product) => boolean = () => true,
): { product: Product; variant: Variant } | null {
  for (const product of c.products) {
    if (!where(product)) continue;
    const variant = product.variants.find((v) => v.itemId === itemId);
    if (variant) return { product, variant };
  }
  return null;
}

export function findVariantBySku(
  c: Catalogue,
  sku: number,
  where: (p: Product) => boolean = () => true,
): { product: Product; variant: Variant } | null {
  for (const product of c.products) {
    if (!where(product)) continue;
    const variant = product.variants.find((v) => v.sku === sku);
    if (variant) return { product, variant };
  }
  return null;
}
