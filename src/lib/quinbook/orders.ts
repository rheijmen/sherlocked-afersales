import "server-only";
import { HOSTS } from "@/config/app";
import { QuinbookError, quinbookGet, quinbookWrite } from "./client";
import { assertOwnCart, dropCart, openOwnCart, withCartLock } from "./own-cart";
import { commitAddPlayers } from "./players";
import { parseLiveRef } from "@/lib/order/live-ref";
import type { OrderBooker, BookOrderInput, BookedOrder, IssuedVoucher, NotBookableReason } from "@/lib/order/types";

// Quinbook order route: cart -> checkout -> payment with paymentHandler "sumup".
// Every write goes through quinbookWrite, which refuses while ORDERS_ENABLED is off.
//
// Proven on 2026-12-06/08 (docs/streams/quinbook.md Q4, e2e spike, order 11895121):
//   POST /v2/order/cart/items            { iSku, quantity }                 -> { iCart }  (own-cart.ts)
//   GET  /v2/order/cart/{iCart}/calculate
//   POST /v2/order/cart/{iCart}/checkout  { customer: { iCustomer }, paymentHandler: "onsite", silent: false, internalInfo }
//   POST /v2/order/{iOrder}/payments      { amount, paymentHandler: "sumup", reference: <SumUp transaction code> }
//   GET  /v2/order/{iOrder}               -> issuedCoupons appear a few seconds after payment
//
// NOT proven yet (quinbook stream to confirm before the flag goes on):
//   - adding a second line to an existing cart: body { iCart, iSku, quantity } is assumed
//   - turning a guest email into a customer (iCustomer): lookup or create. Not implemented.
//   - the voucher code / value / valid-until field names on issuedCoupons.

type CheckoutResponse = { iOrder: number; orderNumber?: string };
type OrderResponse = {
  iOrder: number;
  orderNumber?: string;
  issuedCoupons?: { iCoupon: number; code?: string; amount?: number; validUntil?: string; validThru?: string }[];
};

export class CustomerResolutionNotImplemented extends Error {
  constructor() {
    super("Guest email -> Quinbook customer (iCustomer) is not implemented yet (quinbook stream)");
    this.name = "CustomerResolutionNotImplemented";
  }
}

// Rik's test contact "Newground TEST" in Quinbook (used by every phase 0/1 test order).
const TEST_CUSTOMER_ID = Number(process.env.QUINBOOK_TEST_CUSTOMER_ID ?? 6736797);

const on = (v: string | undefined) => /^(1|true|on|yes)$/i.test((v ?? "").trim());

/**
 * Which Quinbook customer a new order goes to, and whether Quinbook mails it (2026-12-11). Each route
 * has its own switch, default off, until Rik approves it:
 *   test host -> Rik's test contact (silent: false, as all proven test orders)
 *   R1 QUINBOOK_CUSTOMER_FROM_BOOKING: a voucher for a guest picked from today's bookings goes to that
 *      booking's own iCustomer; silent: false, so Quinbook mails the booker the confirmation + voucher PDF.
 *   R2 WALKIN_SALES_ENABLED + QUINBOOK_WALKIN_CUSTOMER_ID: sales without a voucher (merch, Vrij bedrag,
 *      giveaway) go to one fixed "Beurs walk-in" contact; silent: true, nobody gets mail.
 *   R3 VOUCHER_TO_EMAIL_ENABLED (Rik approved 2026-12-15): a voucher to "Ander e-mailadres" (email + name
 *      typed by the host) goes to the Quinbook customer with that email (found via GET /v2/order?search=),
 *      else the checkout creates one from { firstName, lastName, emailAddress, language }; silent: false,
 *      so Quinbook mails the confirmation + voucher PDF to that address. Proven by the quinbook stream
 *      (docs/streams/quinbook.md "R3 live proof": order 11938021, new iCustomer 7373968, deleted 2026-12-16).
 * Anything else is refused before the Solo by refusal() below, and book() throws as a last guard.
 */
export type CustomerRoute =
  | { iCustomer: number; silent: boolean; route: "test" | "booking" | "walkin" }
  | { route: "email"; silent: false; email: string; name: string }
  | { refused: NotBookableReason };

export function customerRoute(
  input: { hostIsTest: boolean; lines: { kind: string }[]; guestCustomerId?: number | null; recipientEmail?: string | null; recipientName?: string | null },
  env: Record<string, string | undefined> = process.env,
): CustomerRoute {
  if (input.hostIsTest) return { iCustomer: TEST_CUSTOMER_ID, silent: false, route: "test" };
  // A round ("Nog een ronde") is always booked on the guest's own account, like a voucher.
  const hasVoucher = input.lines.some((l) => l.kind === "voucher" || l.kind === "round");
  // CART_GUEST_REQUIRED (Rik 2026-12-16): every product sale goes to the chosen guest's account, as a
  // voucher does (R1 / R3, Quinbook mails them). R2 walk-in is then never reached.
  if (hasVoucher || on(env.CART_GUEST_REQUIRED)) {
    // R1: a guest picked from today's bookings.
    if (input.guestCustomerId && on(env.QUINBOOK_CUSTOMER_FROM_BOOKING)) return { iCustomer: input.guestCustomerId, silent: false, route: "booking" };
    // R3: "Ander e-mailadres" with a name.
    if (input.recipientEmail && input.recipientName) {
      if (!on(env.VOUCHER_TO_EMAIL_ENABLED)) return { refused: "voucher_needs_booked_guest" };
      return { route: "email", silent: false, email: input.recipientEmail, name: input.recipientName };
    }
    if (!on(env.QUINBOOK_CUSTOMER_FROM_BOOKING)) return { refused: "customer_lookup_missing" };
    return { refused: "voucher_needs_booked_guest" };
  }
  if (!on(env.WALKIN_SALES_ENABLED)) return { refused: "customer_lookup_missing" };
  const walkin = Number((env.QUINBOOK_WALKIN_CUSTOMER_ID ?? "").trim());
  if (!Number.isInteger(walkin) || walkin <= 0) return { refused: "walkin_not_configured" };
  return { iCustomer: walkin, silent: true, route: "walkin" };
}

// Lines that create a NEW Quinbook order (cart + checkout), which needs a Quinbook customer.
const NEW_ORDER_KINDS = new Set(["voucher", "merch", "free", "giveaway", "round"]);

/**
 * Players (adding players to a booking, paid on the Solo) is behind PLAYERS_ENABLED, default off
 * (Rik 2026-12-16 "ja, bouw Players bijboeken ook"). A players sale holds exactly one players line and
 * nothing else that Quinbook books (a tip is fine): the top-up goes on the booking's own successor order,
 * so mixing it with a new order would split one SumUp payment over two orders.
 */
export function playersRefusal(lines: { kind: string }[], env: Record<string, string | undefined> = process.env): NotBookableReason | null {
  const players = lines.filter((l) => l.kind === "players");
  if (!players.length) return null;
  if (!on(env.PLAYERS_ENABLED)) return "players_not_bookable";
  if (players.length > 1 || lines.some((l) => NEW_ORDER_KINDS.has(l.kind))) return "players_mixed";
  return null;
}

export const quinbookOrderBooker: OrderBooker = {
  get playersBookable() {
    return on(process.env.PLAYERS_ENABLED);
  },
  // Mirrors the throws in book() below, so the sale is refused before the card is charged.
  refusal({ hostIsTest, lines, guestCustomerId, recipientEmail }) {
    const players = playersRefusal(lines);
    if (players) return players;
    if (lines.some((l) => l.kind === "players")) return null;
    const newOrder = lines.filter((l) => NEW_ORDER_KINDS.has(l.kind));
    if (!newOrder.length) return null;
    // R3 only needs to know that an email + name was given; the service passes the email only then.
    const r = customerRoute({ hostIsTest, lines: newOrder, guestCustomerId, recipientEmail, recipientName: recipientEmail ? "given" : null });
    if ("refused" in r) {
      if (r.refused === "walkin_not_configured") console.error("sale refused: WALKIN_SALES_ENABLED is on but QUINBOOK_WALKIN_CUSTOMER_ID is not set");
      return r.refused;
    }
    return null;
  },

  async book(input: BookOrderInput): Promise<BookedOrder> {
    // Players lines change an existing booking (player count + payment), not a new order.
    const playersRefused = playersRefusal(input.lines);
    if (playersRefused) throw new Error(`players: refused (${playersRefused}), nothing booked; sumup ${input.transactionCode ?? "none"}`);
    const players = input.lines.find((l) => l.kind === "players");
    if (players) {
      const live = parseLiveRef(players.booking?.ref ?? "");
      if (!live || !players.booking) throw new Error(`players: unknown booking ref, nothing booked; sumup ${input.transactionCode ?? "none"}`);
      return commitAddPlayers({
        iOrder: live.iOrder,
        iOrderItem: live.iOrderItem,
        startMinutes: live.startMinutes,
        add: players.booking.to - players.booking.from,
        from: players.booking.from,
        expectedCents: players.priceCents * players.qty,
        saleId: input.saleId,
        hostId: input.hostId,
        location: input.location,
        device: input.device ?? null,
        transactionCode: input.transactionCode,
      });
    }
    // A round has its own path (src/lib/quinbook/rounds.ts): its order exists before the payment.
    if (input.lines.some((l) => l.kind === "round")) throw new Error("round: cannot be booked as a product order");
    if (input.lines.some((l) => l.kind === "free" && !l.sku)) throw new Error('Quinbook item "Vrij bedrag 9%" / "Vrij bedrag 21%" is missing');
    const route = customerRoute({
      hostIsTest: HOSTS.some((h) => h.test && h.id === input.hostId),
      lines: input.lines,
      guestCustomerId: input.recipientCustomerId,
      recipientEmail: input.recipientEmail,
      recipientName: input.recipientName,
    });
    if ("refused" in route) throw new CustomerResolutionNotImplemented();
    // R3: the existing customer with this email, else a new one created by the checkout.
    const customer = route.route === "email" ? await customerForEmail(route.email, route.name, input.saleId) : { iCustomer: route.iCustomer };
    const items = input.lines.map((line) => {
      // Free amount: the line price is set with manualAdjustment (absolute line price, proven
      // 2026-12-08 on a cart: docs/streams/quinbook.md), the host's note as its notice.
      // Giveaway (promo): same item, line price 0 via manualAdjustment, marked "Giveaway".
      // UNPROVEN: whether manualAdjustment 0 is applied or read as "no adjustment" (docs/streams/app.md).
      return line.kind === "free"
        ? { iSku: line.sku, quantity: 1, manualAdjustment: line.priceCents / 100, manualAdjustmentNotice: line.note }
        : line.kind === "giveaway"
          ? { iSku: line.sku, quantity: line.qty, manualAdjustment: 0, manualAdjustmentNotice: "Giveaway" }
          : { iSku: line.sku, quantity: line.qty };
    });
    // One cart at a time, and only our own lines in it (own-cart.ts).
    const checkout = await withCartLock(async () => {
      const iCart = await openOwnCart(items[0]);
      let sent = false;
      try {
        for (const item of items.slice(1)) await quinbookWrite("POST", "/v2/order/cart/items", { iCart, ...item });
        await assertOwnCart(iCart, items);
        sent = true;
        return await quinbookWrite<CheckoutResponse>(
          "POST",
          `/v2/order/cart/${iCart}/checkout`,
          {
            customer,
            paymentHandler: "onsite",
            // Test contact, R1 (booker) and R3 (typed address): Quinbook mails the confirmation with the voucher PDF. R2 walk-in: no mail.
            silent: route.silent,
            internalInfo: [
              `host-app sale=${input.saleId} host=${input.hostId} location=${input.location}${input.device ? ` device="${input.device}"` : ""} sumup=${input.transactionCode ?? "none (EUR 0.00)"}`,
              ...input.lines.filter((l) => l.kind === "giveaway").map((l) => `Giveaway ${l.qty}x ${l.name} (host ${input.hostId})`),
              ...input.lines.filter((l) => l.kind === "free").map((l) => `Vrij bedrag ${l.taxRate}% EUR ${(l.priceCents / 100).toFixed(2)}: ${l.note} (host ${input.hostId})`),
            ].join("\n"),
          },
          `checkout-${input.saleId}`,
        );
      } catch (e) {
        // Leave no cart behind for the next sale. Not after a checkout without an answer: that may have worked.
        if (!sent || (e instanceof QuinbookError && e.status >= 400 && e.status < 500)) await dropCart(iCart);
        throw e;
      }
    });
    // Nothing paid (giveaway only): no payment to record.
    if (input.amountCents > 0)
      await quinbookWrite(
      "POST",
      `/v2/order/${checkout.iOrder}/payments`,
      { amount: input.amountCents / 100, paymentHandler: "sumup", reference: input.transactionCode },
      `payment-${input.saleId}`,
    );
    // The checkout response carries no orderNumber (live 2026-12-09); read it back for the paid screen.
    const orderNumber = checkout.orderNumber ?? (await quinbookGet<OrderResponse>(`/v2/order/${checkout.iOrder}`).catch(() => null))?.orderNumber ?? null;
    return { orderId: checkout.iOrder, orderNumber };
  },

  async issuedVouchers(orderId: number): Promise<IssuedVoucher[]> {
    const o = await quinbookGet<OrderResponse>(`/v2/order/${orderId}`);
    return (o.issuedCoupons ?? []).map((c) => ({
      code: c.code ?? String(c.iCoupon),
      creditCents: Math.round((c.amount ?? 0) * 100),
      validUntil: c.validUntil ?? c.validThru ?? null,
    }));
  },
};

// ---- R3: find the Quinbook customer for an email address ----
// GET /v1/Contact/search returns an empty list for our API user (quinbook stream, 2026-12-15), so the
// order search is used: GET /v2/order?search=<email>, then an exact (case-insensitive) match on
// customer.emailAddress. Several orders per customer are normal; if several customers match, the one
// on the most recent order wins (logged, without the address).

type CustomerSearchRow = { iOrder: number; customer?: { iCustomer?: number | null; emailAddress?: string | null } | null };

/** The iCustomer for this email among the search rows, or null. Pure. */
export function pickCustomerByEmail(rows: CustomerSearchRow[], email: string): { iCustomer: number; candidates: number } | null {
  const want = email.trim().toLowerCase();
  const hits = rows.filter((r) => (r.customer?.emailAddress ?? "").trim().toLowerCase() === want && Number.isInteger(r.customer?.iCustomer));
  if (!hits.length) return null;
  const newest = hits.reduce((a, b) => (b.iOrder > a.iOrder ? b : a));
  return { iCustomer: newest.customer!.iCustomer!, candidates: new Set(hits.map((h) => h.customer!.iCustomer)).size };
}

/** "Anna de Vries" -> firstName "Anna", lastName "de Vries"; one word -> lastName "-". Pure. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().replace(/\s+/g, " ").split(" ");
  return { firstName: parts[0] ?? "", lastName: parts.slice(1).join(" ") || "-" };
}

export async function customerForEmail(email: string, name: string, saleId: string): Promise<{ iCustomer: number } | { firstName: string; lastName: string; emailAddress: string; language: string }> {
  const to = new Date(Date.now() + 365 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  let rows: CustomerSearchRow[];
  try {
    const j = await quinbookGet<CustomerSearchRow[] | { items?: CustomerSearchRow[]; data?: CustomerSearchRow[] }>(
      `/v2/order?search=${encodeURIComponent(email)}&dateFrom=2020-01-01&dateTo=${to}&limit=100`,
    );
    rows = Array.isArray(j) ? j : (j.items ?? j.data ?? []);
  } catch (e) {
    // Without the URL: it holds the guest's email.
    throw new Error(`Quinbook customer search failed (HTTP ${(e as { status?: number }).status ?? 0})`);
  }
  const hit = pickCustomerByEmail(rows, email);
  if (hit && hit.candidates > 1) console.warn("R3: several Quinbook customers for one email, newest order wins", { saleId, iCustomer: hit.iCustomer, candidates: hit.candidates });
  if (hit) return { iCustomer: hit.iCustomer };
  // language "en" as proven (order 11938021).
  return { ...splitName(name), emailAddress: email.trim(), language: "en" };
}
