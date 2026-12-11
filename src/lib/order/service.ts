import { HOSTS, MAX_PAYMENT_ATTEMPTS, type Host } from "@/config/app";
import { DuplicateSaleError } from "./types";
import type { Catalogue } from "@/lib/catalogue/types";
import type { PaymentProvider } from "@/lib/payment/types";
import type { BookingInfo, PlayersQuote } from "@/lib/players";
import { bookingRefs, pickupOrderIds, quoteCart, type PickupPayInfo } from "./quote";
import type { GuestDirectory, OrderBooker, Sale, SaleLog, SaleRequest, StartSaleResult } from "./types";

// The sale, in the order the plan prescribes (docs/PLAN.md, "Order of writes"):
//   1. re-check price and stock against a fresh catalogue
//   2. log the sale (host attribution) before any money moves
//   3. take payment on the reader; auto-retry up to MAX_PAYMENT_ATTEMPTS after a decline
//   4. only after a successful payment: book the Quinbook order + payment ("sumup")
//   5. Quinbook issues and mails the voucher; we read the codes back for the paid screen
// A crash between 3 and 4 leaves a paid sale in the log with status "paid": it is
// retried or repaired, never charged twice, and never yields a code without payment.

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export type SaleServiceDeps = {
  freshCatalogue: () => Promise<Catalogue>;
  payment: PaymentProvider;
  orders: OrderBooker;
  log: SaleLog;
  guests: GuestDirectory;
  /** Resolves a booking ref (Players lines) to the booking, server-side. */
  bookings: (ref: string) => Promise<BookingInfo | null>;
  /** Live players prices (Quinbook cart calculate); empty in demo, where the price table is used. */
  playersQuotes?: (lines: SaleRequest["lines"]) => Promise<Record<string, PlayersQuote>>;
  /** Pickup payments: fresh order state from Quinbook (open amount), keyed by iOrder. */
  pickupOrders?: (ids: number[]) => Promise<Record<number, PickupPayInfo | null>>;
  /** PICKUP_PAY_ENABLED (default on in tests; the runtime reads the env). */
  pickupPay?: () => boolean;
  newId: () => string;
  now?: () => Date;
  /** Is this a paired reader? Defaults to "any non-empty id" (tests, demo). */
  isReader?: (id: string) => Promise<boolean>;
  /** SumUp safety cap per payment in cents (SUMUP_MAX_AMOUNT_CENTS); checked before the sale is logged. */
  maxAmountCents?: number;
  /** Host directory (live: L1nda). Defaults to the static list (tests, demo). */
  findHost?: (id: string) => Promise<Host | null>;
};

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * A paid sale that needs a person: one log line for the Vercel logs. Ids, host, device, the SumUp
 * transaction code and the amount only; no guest data (emails are masked out of the error text).
 */
export function reportRepair(sale: Sale, log: (msg: string) => void = console.error) {
  const error = (sale.lastError ?? "").replace(/[^\s@<>"']+@[^\s@<>"']+/g, "<email>").slice(0, 300);
  log(
    `NEEDS_REPAIR ${JSON.stringify({ saleId: sale.id, hostId: sale.hostId, device: sale.deviceName ?? null, location: sale.location, totalCents: sale.totalCents, sumup: sale.payment?.transactionCode ?? null, error })}`,
  );
}

export function createSaleService(deps: SaleServiceDeps) {
  const now = () => (deps.now ? deps.now() : new Date());

  async function startAttempt(sale: Sale): Promise<Sale> {
    sale.attempt += 1;
    sale.status = "paying";
    const started = await deps.payment.startCheckout({
      saleId: sale.id,
      attempt: sale.attempt,
      amountCents: sale.totalCents,
      currency: "EUR",
      readerId: sale.readerId!,
      description: `Sherlocked ${sale.lines.map((l) => `${l.qty}x ${l.name}${l.size ? ` ${l.size}` : ""}`).join(", ")}`.slice(0, 120),
      hostId: sale.hostId,
      location: sale.location,
      tips: false,
    });
    sale.checkoutId = started.checkoutId;
    await deps.log.update(sale);
    return sale;
  }

  async function book(sale: Sale): Promise<Sale> {
    try {
      const order = await deps.orders.book({
        saleId: sale.id,
        hostId: sale.hostId,
        location: sale.location,
        device: sale.deviceName ?? null,
        lines: sale.lines,
        recipientEmail: sale.recipientEmail,
        recipientCustomerId: sale.recipientCustomerId ?? null,
        amountCents: sale.totalCents,
        transactionCode: sale.payment?.transactionCode ?? null,
      });
      sale.order = order;
      sale.status = "booked";
      sale.lastError = null;
    } catch (e) {
      sale.status = "needs_repair";
      sale.lastError = e instanceof Error ? e.message : String(e);
      reportRepair(sale);
    }
    await deps.log.update(sale);
    return sale;
  }

  return {
    async start(req: SaleRequest): Promise<StartSaleResult> {
      const existing = await deps.log.findByClientSaleId(req.clientSaleId);
      if (existing) return { ok: true, sale: existing };

      const host = deps.findHost ? await deps.findHost(req.hostId) : (HOSTS.find((h) => h.id === req.hostId) ?? null);
      if (!host) return { ok: false, error: "unknown_host" };

      const refs = bookingRefs(req.lines);
      const bookings = Object.fromEntries(await Promise.all(refs.map(async (r) => [r, await deps.bookings(r)] as const)));
      const playersQuotes = deps.playersQuotes ? await deps.playersQuotes(req.lines) : {};
      const pickupIds = pickupOrderIds(req.lines);
      const pickupOrders = pickupIds.length && deps.pickupOrders ? await deps.pickupOrders(pickupIds) : {};
      const quote = quoteCart(await deps.freshCatalogue(), req.lines, host, bookings, playersQuotes, pickupOrders, deps.pickupPay ? deps.pickupPay() : true);
      if (!quote.ok) return { ok: false, error: "quote_failed", problems: quote.problems };
      // Above the cap the reader would refuse it: say so now, before any OS row or Quinbook write.
      if (!quote.noPayment && deps.maxAmountCents != null && quote.totalCents > deps.maxAmountCents) return { ok: false, error: "above_cap", capCents: deps.maxAmountCents };

      // Something to pay: it goes to this tablet's own reader, which must be a paired one.
      let readerId: string | null = null;
      if (!quote.noPayment) {
        if (!req.readerId) return { ok: false, error: "reader_required" };
        const known = deps.isReader ? await deps.isReader(req.readerId) : true;
        if (!known) return { ok: false, error: "unknown_reader" };
        readerId = req.readerId;
      }

      let recipientEmail: string | null = null;
      let recipientCustomerId: number | null = null;
      if (quote.hasVoucher) {
        if (!req.recipient) return { ok: false, error: "recipient_required" };
        if (req.recipient.type === "email") {
          if (!EMAIL_RE.test(req.recipient.email)) return { ok: false, error: "invalid_email" };
          recipientEmail = req.recipient.email.trim();
        } else {
          recipientEmail = await deps.guests.emailFor(req.recipient.guestRef);
          if (!recipientEmail) return { ok: false, error: "unknown_guest" };
          recipientCustomerId = (await deps.guests.customerFor?.(req.recipient.guestRef)) ?? null;
        }
      }

      // A booking that is known to fail (no customer route, players not built yet) is refused BEFORE
      // anything is logged or charged: otherwise the guest pays and the sale ends as needs_repair.
      const notBookable = deps.orders.refusal?.({ hostIsTest: !!host.test, lines: quote.lines, guestCustomerId: recipientCustomerId }) ?? null;
      if (notBookable) return { ok: false, error: "not_bookable", reason: notBookable };

      const sale: Sale = {
        // The tablet's per-checkout UUID doubles as the sale id, so two near-simultaneous taps
        // collide on the OS primary key instead of starting two sales.
        id: UUID_RE.test(req.clientSaleId) ? req.clientSaleId.toLowerCase() : deps.newId(),
        clientSaleId: req.clientSaleId,
        createdAt: now().toISOString(),
        hostId: host.id,
        hostName: host.name,
        testHost: !!host.test,
        location: req.location,
        lines: quote.lines,
        totalCents: quote.totalCents,
        recipientEmail,
        recipientCustomerId,
        status: "paying",
        attempt: 0,
        readerId,
        deviceName: req.deviceName ?? null,
        checkoutId: null,
        payment: null,
        order: null,
        vouchers: [],
        lastError: null,
      };
      try {
        await deps.log.create(sale);
      } catch (e) {
        if (e instanceof DuplicateSaleError) {
          const first = await deps.log.findByClientSaleId(req.clientSaleId);
          return first ? { ok: true, sale: first } : { ok: false, error: "duplicate_request" };
        }
        throw e;
      }
      // Giveaway only (EUR 0.00): no card reader, book straight away.
      if (quote.noPayment) {
        sale.status = "paid";
        sale.paidAt = now().toISOString();
        await deps.log.update(sale);
        return { ok: true, sale: await book(sale) };
      }
      return { ok: true, sale: await startAttempt(sale) };
    },

    poll,
    cancel,
  };

  /** Advance a sale: read the payment result, auto-retry a decline, book after payment. */
  async function poll(saleId: string): Promise<Sale | null> {
    const sale = await deps.log.get(saleId);
    if (!sale) return null;

    if (sale.status === "paying" && sale.checkoutId) {
      const result = await deps.payment.getResult(sale.checkoutId);
      if (result.status === "successful") {
        sale.payment = { transactionCode: result.transactionCode, transactionId: result.transactionId, tipCents: result.tipCents };
        if (result.amountCents - result.tipCents !== sale.totalCents) {
          // Never book on an amount we did not ask for: a person checks SumUp.
          sale.status = "needs_repair";
          sale.lastError = `amount_mismatch: paid ${result.amountCents} (tip ${result.tipCents}), expected ${sale.totalCents}`;
          reportRepair(sale);
          await deps.log.update(sale);
          return sale;
        }
        sale.status = "paid";
        sale.paidAt = now().toISOString();
        await deps.log.update(sale);
      } else if (result.status === "failed") {
        sale.lastError = sale.cancelRequested ? "cancelled" : result.reason;
        if (!sale.cancelRequested && result.reason === "declined" && sale.attempt < MAX_PAYMENT_ATTEMPTS) return startAttempt(sale);
        sale.status = "failed";
        await deps.log.update(sale);
        return sale;
      } else {
        return sale;
      }
    }

    if (sale.status === "paid") return book(sale);

    if (sale.status === "booked" && sale.order && sale.lines.some((l) => l.kind === "voucher") && !sale.vouchers.length) {
      sale.vouchers = await deps.orders.issuedVouchers(sale.order.orderId);
      if (sale.vouchers.length) await deps.log.update(sale);
    }
    return sale;
  }

  /** Host taps "Annuleer" while the amount is on the reader. */
  async function cancel(saleId: string): Promise<Sale | null> {
    const sale = await deps.log.get(saleId);
    if (!sale || sale.status !== "paying" || !sale.checkoutId) return sale;
    // Mark first, so a FAILED result from the terminate is never retried as a decline
    // (SumUp reports a terminated checkout as FAILED, proven 2026-12-08).
    sale.cancelRequested = true;
    await deps.log.update(sale);
    await deps.payment.cancel(sale.checkoutId);
    // The final state still comes from the provider (a card may have been tapped just before).
    // Still pending: stay "paying"; the next poll settles it without a retry.
    return (await poll(saleId)) ?? sale;
  }
}

export type SaleService = ReturnType<typeof createSaleService>;
