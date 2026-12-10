// Subset of Quinbook's StockItemDto / category as returned by GET /v1/stock/{language}.
// Field list verified against a live read on 2026-12-08 (x-request-id bc879032e1f24929a91da6e7163d4073).

export type QuinbookStockItem = {
  iStockItem: number;
  iSku: number;
  name: string;
  type: "PHYSICAL" | "DIGITAL";
  digitalType: "COUPON" | "ESPOTO" | "TABGAME" | "GAME" | "GENERIC" | "VARIABLE" | null;
  /** Voucher credit (value). Separate from `price` (what the guest pays). */
  digitalValue: number | null;
  digitalExpire?: number | null;
  price: number;
  taxrate: number;
  iTaxgroup: number | null;
  totalStock: number | null;
  minStock: number | null;
  /** Stock tracking on. When false, totalStock is meaningless (often negative = units sold). */
  hasStock: boolean;
  visibleOffline: boolean;
  visibleOnline: boolean;
  deletedAt: string | null;
  /** Comma-separated category ids, e.g. "2771,4599". Null when the item is in no category. */
  categoryIds: string | null;
  /** Comma-separated "categoryId:sort" pairs, e.g. "2771:6,4599:5". */
  categorySorts: string | null;
  sort: number | null;
  imageSmallUrl: string | null;
  imageMediumUrl: string | null;
  imageFullUrl: string | null;
};

export type QuinbookStockCategory = {
  iStockCategory: number;
  name: string;
  sort: number;
  visibleOffline: boolean;
};

export type QuinbookStockResponse = {
  items: QuinbookStockItem[];
  categories: QuinbookStockCategory[];
};
