import "server-only";
import { osDbEnabled, withDbLock } from "@/lib/os-db";
import { amsterdamToIso } from "./bookings";
import { quinbookGet, quinbookWrite, QuinbookError } from "./client";

// Every sale its own Quinbook cart.
//
// POST /v2/order/cart/items without iCart uses the most recent open cart of our API user, and only makes a
// new one when none is open (Quinbook's own description; seen live 2026-12-31, also with a cart made by
// to-cart). There is no call that forces a new cart. So two things keep sales apart:
//   1. withCartLock: one cart at a time over all tablets (a lock in the OS database).
//   2. openOwnCart / assertOwnCart: the cart must hold our lines and nothing else, also when the lock is
//      not there (no database) or an earlier crash left a cart open.

export type CartLine = { iCartItem?: number; id?: number; iSku?: number; quantity?: number };
type Cart = { iCart?: number; items?: CartLine[] | null; status?: string; modifiedAt?: string | null; createdAt?: string | null };

const ATTEMPTS = 5;
const WAIT_MS = 1200;
/** No sale keeps a cart open this long; older ones were left behind. */
const STALE_MS = 3 * 60_000;

const unwrap = <T>(r: unknown): T => ((r as { data?: T } | null)?.data ?? r) as T;
const lineId = (l: CartLine) => Number(l.iCartItem ?? l.id);

let queue: Promise<unknown> = Promise.resolve();

/** Runs work while no other sale has a cart open. Without the lock the checks below still hold. */
export async function withCartLock<T>(work: () => Promise<T>): Promise<T> {
  // First a queue within this instance, so waiting sales do not use up its few database connections.
  const turn = queue.then(() => (osDbEnabled() ? withDbLock("aftersales-quinbook-cart", work) : work()));
  queue = turn.catch(() => undefined);
  return turn;
}

/** Deletes a cart that nobody needs any more. Never throws. */
export async function dropCart(iCart: number): Promise<void> {
  await quinbookWrite("DELETE", `/v2/order/cart/${iCart}`).catch((e) => {
    console.warn("cart: cleanup failed", { iCart, message: e instanceof Error ? e.message.slice(0, 200) : "error" });
  });
}

/** Deletes the cart when it was last touched more than STALE_MS ago. */
async function dropIfLeftBehind(iCart: number, now: number): Promise<void> {
  const carts = unwrap<Cart[] | null>(await quinbookGet("/v2/order/cart").catch(() => null));
  const cart = Array.isArray(carts) ? carts.find((c) => c.iCart === iCart) : undefined;
  const at = Date.parse(amsterdamToIso(cart?.modifiedAt ?? cart?.createdAt ?? "") ?? "");
  if (!cart || !Number.isFinite(at) || now - at < STALE_MS) return;
  console.warn("cart: deleting a cart that was left behind", { iCart });
  await dropCart(iCart);
}

/** Adds the first line and returns a cart that holds only that line. */
export async function openOwnCart(item: { iSku?: number | null; quantity: number } & Record<string, unknown>, wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))): Promise<number> {
  for (let attempt = 1; ; attempt++) {
    const cart = unwrap<Cart>(await quinbookWrite("POST", "/v2/order/cart/items", item));
    if (!cart?.iCart) throw new Error("Quinbook returned no cart");
    if (!Array.isArray(cart.items) || !cart.items.length) throw new Error(`Quinbook returned no cart lines, cart ${cart.iCart}`);
    if (cart.items.length === 1 && sameLine(cart.items[0], item)) return cart.iCart;
    // Someone else's cart: take our line out again (the newest one with our article) and try later.
    const own = cart.items.filter((l) => sameLine(l, item)).sort((a, b) => lineId(b) - lineId(a))[0];
    console.warn("cart: shared with another sale, trying again", { iCart: cart.iCart, lines: cart.items.length, attempt });
    if (own)
      await quinbookWrite("DELETE", `/v2/order/cart/${cart.iCart}/items/${lineId(own)}`).catch((e) => {
        // 404: the other sale is already gone, and the cart with it.
        if (!(e instanceof QuinbookError && e.status === 404)) throw e;
      });
    if (attempt >= ATTEMPTS) throw new Error(`Quinbook cart ${cart.iCart} is in use by another sale, nothing booked`);
    await dropIfLeftBehind(cart.iCart, Date.now());
    await wait(WAIT_MS);
  }
}

const sameLine = (l: CartLine, want: { iSku?: number | null; quantity: number }) => Number(l.iSku) === Number(want.iSku) && Number(l.quantity) === want.quantity;

/** Just before the checkout: the cart holds exactly these lines, in any order. */
export async function assertOwnCart(iCart: number, want: { iSku?: number | null; quantity: number }[]): Promise<void> {
  const cart = unwrap<Cart>(await quinbookGet(`/v2/order/cart/${iCart}`));
  const left = [...(cart?.items ?? [])];
  for (const w of want) {
    const i = left.findIndex((l) => sameLine(l, w));
    if (i < 0) throw new Error(`Quinbook cart ${iCart} misses a line of this sale, nothing booked`);
    left.splice(i, 1);
  }
  if (left.length) throw new Error(`Quinbook cart ${iCart} holds lines of another sale, nothing booked`);
}
