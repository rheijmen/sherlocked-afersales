import { HOSTS, MAX_PAYMENT_ATTEMPTS, type Host, type LocationId } from "@/config/app";
import { DuplicateSaleError, RoundStopped } from "./types";
import { readerErrorCode } from "@/lib/payment/reader-errors";
import type { Catalogue } from "@/lib/catalogue/types";
import type { PaymentProvider } from "@/lib/payment/types";
import type { BookingInfo, PlayersQuote } from "@/lib/players";
import type { RoundLineInput, RoundState } from "@/lib/rounds/types";
import { bookingRefs, lineKey, quoteCart } from "./quote";
import { orderCentsOf, quoteWithTip } from "./tip";
import { afterAttempt, INVOICE_CLAIM_STALE_MS, invoiceDue, newInvoiceState, parseInvoiceRequest, retryRound, type InvoiceState } from "./invoice";
import type { InvoiceSender } from "@/lib/quinbook/invoice";
import { matchesCondition, type GuestDirectory, type OrderBooker, type RoundBooker, type Sale, type SaleCondition, type SaleLog, type SaleRequest, type StartSaleResult } from "./types";

// The sale, in the order the plan prescribes (docs/PLAN.md, "Order of writes"):
//   1. re-check price and stock against a fresh catalogue
//   2. log the sale (host attribution) before any money moves
//   3. take payment on the reader; auto-retry up to MAX_PAYMENT_ATTEMPTS after a decline
//   4. only after a successful payment: book the Quinbook order + payment ("sumup")
//   5. Quinbook issues and mails the voucher; we read the codes back for the paid screen
// A crash between 3 and 4 leaves a paid sale in the log with status "paid": it is
// retried or repaired, never charged twice, and never yields a code without payment.

export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/** Lines that create a NEW Quinbook order (mirrors src/lib/quinbook/orders.ts). */
const NEW_ORDER_KINDS = new Set(["voucher", "merch", "free", "giveaway", "round"]);

/** The sweep looks at rounds older than this; a normal sale is long finished by then (upsell.md 8.3). */
export const ROUND_SWEEP_MINUTES = 15;
/** SumUp still has no result this long after the start: treated as not paid. */
export const ROUND_GIVE_UP_MINUTES = 30;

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
  /** "Nog een ronde": books the slot before the payment. Missing or disabled: such a line is refused. */
  rounds?: RoundBooker;
  newId: () => string;
  now?: () => Date;
  /** Is this a paired reader? Defaults to "any non-empty id" (tests, demo). */
  isReader?: (id: string) => Promise<boolean>;
  /**
   * SumUp safety cap per payment in cents (SUMUP_MAX_AMOUNT_CENTS); checked before the sale is logged.
   * null: the configured value is invalid, so no card payment is started at all. Undefined: no cap (tests).
   */
  maxAmountCents?: number | null;
  /**
   * Is this Solo online right now (SumUp reader status)? false: refused before the sale is logged.
   * null: unknown (older firmware, SumUp error): the start itself decides.
   */
  readerOnline?: (readerId: string) => Promise<boolean | null>;
  /** Tips on (TIPS_ENABLED). Off: a tip line is refused (not_allowed). */
  tipsEnabled?: boolean;
  /** "Factuur mailen naar..." on (INVOICE_EMAIL_ENABLED). Off: a sale with an invoice address is refused. */
  invoiceEnabled?: () => boolean;
  /** Sends the invoice after booking (Quinbook PATCH recipient + resend-invoice). */
  invoices?: InvoiceSender;
  /** CART_GUEST_REQUIRED: every new-order sale needs a guest (R1 booking or R3 email). */
  cartGuestRequired?: () => boolean;
  /** Host directory (live: L1nda). Defaults to the static list (tests, demo). */
  findHost?: (id: string, location?: LocationId) => Promise<Host | null>;
};

/**
 * A booking claim older than this is taken over (the instance that held it crashed). Longer than
 * any serverless run, so a live claim is never taken over while its book() still runs.
 */
export const BOOKING_CLAIM_STALE_MS = 15 * 60 * 1000;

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

  /**
   * Compare-and-set: write the sale only if the stored one still matches (security review
   * 2026-12-15). Of two overlapping polls exactly one books, retries or settles a sale.
   */
  async function writeIf(sale: Sale, cond: SaleCondition): Promise<boolean> {
    let ok: boolean;
    if (deps.log.updateIf) ok = await deps.log.updateIf(sale, cond);
    else {
      // A log without compare-and-set (test fakes): check, then write. Not atomic.
      const cur = await deps.log.get(sale.id);
      ok = !!cur && matchesCondition(cur, cond);
      if (ok) await deps.log.update(sale);
    }
    // Never silent (stuck EUR 1 sale, 2026-12-15): a miss is normal in a race, and a bug otherwise.
    if (!ok) console.warn("sale CAS miss", { saleId: sale.id, want: cond, next: sale.status });
    return ok;
  }
  const staleClaimCutoff = () => new Date(now().getTime() - BOOKING_CLAIM_STALE_MS).toISOString();
  /** Lost a race: whatever the winner stored is the answer. */
  const stored = async (sale: Sale) => (await deps.log.get(sale.id)) ?? sale;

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

  // ---- "Nog een ronde": booked first, paid second (docs/streams/upsell.md 8.3) ----

  const roundPlan = (sale: Sale) => sale.lines.find((l) => l.kind === "round")?.round ?? null;
  /** Stores what exists in Quinbook so far, on the sale and in the log. */
  const roundProgress = (sale: Sale) => async (patch: Partial<RoundState>) => {
    sale.round = { ...sale.round, ...patch };
    await deps.log.update(sale);
  };

  /** Undo a round that was not paid. Never throws: what stays open is picked up by the next poll or the sweep. */
  async function releaseRound(sale: Sale): Promise<Sale> {
    const plan = roundPlan(sale);
    if (sale.status !== "failed" || !sale.round || sale.round.releasedAt || !plan || !deps.rounds) return sale;
    try {
      await deps.rounds.release(sale, plan, sale.lastError?.split(":")[0] ?? "not paid", roundProgress(sale));
    } catch (e) {
      console.error("round not cleaned up yet, the sweep tries again", { saleId: sale.id, orderId: sale.round?.orderId ?? null, message: e instanceof Error ? e.message.slice(0, 160) : "error" });
    }
    return sale;
  }

  /** Claim the booking of a paid sale, then book it in Quinbook. Only the claim holder books. */
  async function claimAndBook(sale: Sale): Promise<Sale> {
    const claimed: Sale = { ...sale, bookingClaimAt: now().toISOString() };
    if (!(await writeIf(claimed, { status: "paid", unclaimedBefore: staleClaimCutoff() }))) return stored(sale);
    return book(claimed);
  }

  async function book(sale: Sale): Promise<Sale> {
    // Tip only: SumUp took the tip, there is nothing for Quinbook.
    if (!sale.lines.length) {
      sale.status = "booked";
      sale.lastError = null;
      await deps.log.update(sale);
      return sale;
    }
    try {
      if (sale.round) {
        // The order exists already: only the payment and the mail are left.
        const { orderId } = sale.round;
        if (!orderId || !sale.payment || !deps.rounds) throw new Error("round: paid, but there is no order to put the payment on");
        const r = await deps.rounds.confirm({ saleId: sale.id, orderId, amountCents: orderCentsOf(sale), transactionCode: sale.payment.transactionCode });
        sale.round = { ...sale.round, mail: r.mail };
        sale.order = { orderId, orderNumber: r.orderNumber ?? sale.round.orderNumber ?? null };
      } else sale.order = await deps.orders.book({
        saleId: sale.id,
        hostId: sale.hostId,
        location: sale.location,
        device: sale.deviceName ?? null,
        lines: sale.lines,
        recipientEmail: sale.recipientEmail,
        recipientCustomerId: sale.recipientCustomerId ?? null,
        recipientName: sale.recipientName ?? null,
        // Quinbook gets the order amount only; the tip stays out (not revenue, no VAT).
        amountCents: orderCentsOf(sale),
        transactionCode: sale.payment?.transactionCode ?? null,
      });
      sale.status = "booked";
      sale.lastError = null;
    } catch (e) {
      sale.status = "needs_repair";
      sale.lastError = e instanceof Error ? e.message : String(e);
      reportRepair(sale);
    }
    await deps.log.update(sale);
    // The invoice is its own step, on the next poll: whatever happens there, the booked sale stands,
    // and the tablet hears "booked" without waiting for Quinbook's invoice calls (Rik, 2026-12-16).
    return sale;
  }

  /**
   * One try at "Factuur mailen naar..." for a booked sale: claim it (compare-and-set), PATCH the
   * recipient once when company fields were given, then resend-invoice. Never throws, never changes
   * the sale's status; a failure only marks the invoice failed (the host can retry).
   */
  async function advanceInvoice(sale: Sale): Promise<Sale> {
    const inv = sale.invoice;
    if (sale.status !== "booked" || !sale.order || !inv || !deps.invoices || !invoiceDue(inv, now())) return sale;
    const t = now();
    const claimed: Sale = { ...sale, invoice: { ...inv, claimAt: t.toISOString() } };
    const cutoff = new Date(t.getTime() - INVOICE_CLAIM_STALE_MS).toISOString();
    if (!(await writeIf(claimed, { status: "booked", invoiceStatus: "pending", invoiceUnclaimedBefore: cutoff }))) return stored(sale);
    let next: InvoiceState = claimed.invoice!;
    try {
      const orderId = sale.order.orderId;
      if (next.recipient && !next.recipientPatched) {
        const p = await deps.invoices.patchRecipient(orderId, next.recipient, `invoice-recipient-${sale.id}-${next.manualRetries}`);
        if (!p.ok) next = afterAttempt(next, { kind: "patch_failed", code: p.code }, now());
        else next = { ...next, recipientPatched: true };
      }
      if (next.status === "pending") {
        const r = await deps.invoices.resend(orderId, next.email!, `invoice-${sale.id}-${next.manualRetries}-${next.autoAttempts}`);
        next = afterAttempt(next, r, now());
      }
    } catch (e) {
      next = afterAttempt(next, { kind: "error", code: "error" }, now());
      console.error("invoice step failed", { saleId: sale.id, message: e instanceof Error ? e.message.slice(0, 120) : "error" });
    }
    if (next.status === "failed") console.warn("invoice not sent", { saleId: sale.id, orderId: sale.order.orderId, to: next.to, error: next.lastError, retries: next.manualRetries });
    const out: Sale = { ...claimed, invoice: next };
    await deps.log.update(out);
    return out;
  }

  return {
    async start(req: SaleRequest): Promise<StartSaleResult> {
      const existing = await deps.log.findByClientSaleId(req.clientSaleId);
      if (existing) return { ok: true, sale: existing };

      const host = deps.findHost ? await deps.findHost(req.hostId, req.location) : (HOSTS.find((h) => h.id === req.hostId) ?? null);
      if (!host) return { ok: false, error: "unknown_host" };

      // Players lines that can never be booked are refused before pricing: no Quinbook calls for them.
      if (deps.orders.playersBookable === false && req.lines.some((l) => l.type === "players")) return { ok: false, error: "not_bookable", reason: "players_not_bookable" };

      const rounds = req.lines.filter((l): l is RoundLineInput => l.type === "round");
      if (rounds.length) {
        if (!deps.rounds?.enabled) return { ok: false, error: "not_bookable", reason: "round_not_bookable" };
        if (rounds.length > 1 || req.lines.some((l) => l.type !== "round" && l.type !== "tip")) return { ok: false, error: "not_bookable", reason: "round_mixed" };
      }
      const roundQuotes = rounds.length ? { [lineKey(rounds[0])]: await deps.rounds!.quote(rounds[0]) } : {};

      const refs = bookingRefs(req.lines);
      const bookings = Object.fromEntries(await Promise.all(refs.map(async (r) => [r, await deps.bookings(r)] as const)));
      const playersQuotes = deps.playersQuotes ? await deps.playersQuotes(req.lines) : {};
      const catalogue = await deps.freshCatalogue();
      // The tip is added to what SumUp charges, never to the Quinbook order (src/lib/order/tip.ts).
      const quote = quoteWithTip(req.lines, (rest) => quoteCart(catalogue, rest, host, bookings, playersQuotes, roundQuotes), { enabled: !!deps.tipsEnabled, host });
      if (!quote.ok) return { ok: false, error: "quote_failed", problems: quote.problems };
      // Above the cap the reader would refuse it: say so now, before any OS row or Quinbook write.
      if (!quote.noPayment && deps.maxAmountCents === null) {
        console.error("sale refused: SUMUP_MAX_AMOUNT_CENTS is not a whole number of cents");
        return { ok: false, error: "payment_misconfigured" };
      }
      if (!quote.noPayment && deps.maxAmountCents != null && quote.totalCents > deps.maxAmountCents) return { ok: false, error: "above_cap", capCents: deps.maxAmountCents };

      // Something to pay: it goes to this tablet's own reader, which must be a paired one.
      let readerId: string | null = null;
      if (!quote.noPayment) {
        if (!req.readerId) return { ok: false, error: "reader_required" };
        const known = deps.isReader ? await deps.isReader(req.readerId) : true;
        if (!known) return { ok: false, error: "unknown_reader" };
        // An empty or switched-off Solo still looks paired: ask SumUp before anything is logged.
        if (deps.readerOnline && (await deps.readerOnline(req.readerId)) === false) return { ok: false, error: "reader_offline" };
        readerId = req.readerId;
      }

      let recipientEmail: string | null = null;
      let recipientCustomerId: number | null = null;
      let recipientName: string | null = null;
      // CART_GUEST_REQUIRED (Rik 2026-12-16): every sale that creates a Quinbook order is tied to a guest
      // (a booking of today, or "Ander e-mailadres"), not only voucher sales. Players and tip-only are not.
      const guestMode = !!deps.cartGuestRequired?.();
      const newOrder = quote.lines.some((l) => NEW_ORDER_KINDS.has(l.kind));
      if (quote.hasVoucher || rounds.length || (guestMode && newOrder)) {
        if (!req.recipient) return { ok: false, error: "recipient_required" };
        if (req.recipient.type === "email") {
          if (!EMAIL_RE.test(req.recipient.email)) return { ok: false, error: "invalid_email" };
          recipientEmail = req.recipient.email.trim();
          // R3 creates a Quinbook customer with this name when the address is new.
          const name = typeof req.recipient.name === "string" ? req.recipient.name.trim().replace(/\s+/g, " ") : "";
          if (name && (name.length < 2 || name.length > 80)) return { ok: false, error: "invalid_name" };
          recipientName = name || null;
        } else {
          recipientEmail = await deps.guests.emailFor(req.recipient.guestRef);
          if (!recipientEmail) return { ok: false, error: "unknown_guest" };
          recipientCustomerId = (await deps.guests.customerFor?.(req.recipient.guestRef)) ?? null;
        }
        // A test round is booked on the TEST contact: never mail (or invoice) the guest that was picked.
        if (rounds.length && host.test) [recipientEmail, recipientCustomerId, recipientName] = [null, null, null];
      }

      // The invoice step, checked before anything is logged or charged.
      let invoice: InvoiceState | null = null;
      const invoiceOn = !!deps.invoiceEnabled?.() && !!deps.invoices;
      const wantsInvoice = req.invoice !== undefined && req.invoice !== null;
      if (wantsInvoice && !invoiceOn) return { ok: false, error: "invoice_disabled" };
      // Tip only: no Quinbook order, so no invoice.
      if (wantsInvoice && !quote.lines.length) return { ok: false, error: "invoice_not_possible" };
      if (guestMode && invoiceOn && quote.lines.length) {
        // Guest mode: the invoice always goes to the chosen guest's own email ("Afrekenen"); company
        // fields only with "Afrekenen + factuurgegevens". Players: the booker's email, only with company fields.
        let to: string | null = null;
        if (newOrder) to = recipientEmail;
        else if (wantsInvoice) {
          const players = quote.lines.find((l) => l.kind === "players");
          to = players?.booking ? await deps.guests.emailFor(players.booking.ref) : null;
          if (!to) return { ok: false, error: "invoice_email" };
        }
        if (to) {
          const parsed = parseInvoiceRequest({ ...(wantsInvoice ? (req.invoice as object) : {}), email: to });
          if (!parsed.ok) return { ok: false, error: parsed.problem };
          invoice = newInvoiceState(parsed.email, parsed.recipient);
        }
      } else if (wantsInvoice) {
        // "Factuur mailen naar..." with a typed address (guest mode off).
        const parsed = parseInvoiceRequest(req.invoice);
        if (!parsed.ok) return { ok: false, error: parsed.problem };
        invoice = newInvoiceState(parsed.email, parsed.recipient);
      }

      // A booking that is known to fail (no customer route, players not built yet) is refused BEFORE
      // anything is logged or charged: otherwise the guest pays and the sale ends as needs_repair.
      const notBookable = deps.orders.refusal?.({ hostIsTest: !!host.test, lines: quote.lines, guestCustomerId: recipientCustomerId, recipientEmail: recipientName ? recipientEmail : null }) ?? null;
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
        tipCents: quote.tipCents,
        recipientEmail,
        recipientCustomerId,
        recipientName,
        invoice,
        status: "paying",
        attempt: 0,
        readerId,
        deviceName: req.deviceName ?? null,
        checkoutId: null,
        payment: null,
        order: null,
        ...(rounds.length ? { round: {} } : {}),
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
        // This request created the sale and books it: the claim goes in the same write.
        sale.bookingClaimAt = sale.paidAt;
        if (!(await writeIf(sale, { status: "paying", checkoutId: null }))) return { ok: true, sale: await stored(sale) };
        return { ok: true, sale: await book(sale) };
      }
      // A round is booked before the amount goes on the Solo: then it cannot be paid and already taken.
      const plan = roundPlan(sale);
      if (plan) {
        try {
          await deps.rounds!.reserve(sale, plan, roundProgress(sale));
        } catch (e) {
          const stop = e instanceof RoundStopped ? e.stop : { reason: "failed" as const };
          sale.status = "failed";
          sale.lastError = stop.reason;
          await deps.log.update(sale);
          await releaseRound(sale);
          return { ok: false, error: "round_failed", ...stop };
        }
      }
      try {
        return { ok: true, sale: await startAttempt(sale) };
      } catch (e) {
        // Nothing was charged: the Solo refused the amount. Close the sale, tell the host why.
        const code = readerErrorCode(e);
        sale.status = "failed";
        sale.lastError = code ?? "start_failed";
        await deps.log.update(sale);
        await releaseRound(sale);
        if (code) return { ok: false, error: code };
        throw e;
      }
    },

    poll,
    cancel,
    sweepRounds,
    retryInvoice,
    openInvoices: async (hostId: string) => (deps.log.openInvoices ? deps.log.openInvoices(hostId) : []),
  };

  /**
   * Host taps "Opnieuw versturen" (failed, max 3) or "Versturen" on the login notice (pending, nobody
   * polled it). Only the sale's own host. Starts a new round and tries once right away.
   */
  async function retryInvoice(saleId: string, hostId: string): Promise<{ ok: true; sale: Sale } | { ok: false; error: "not_found" | "forbidden" | "not_retryable" }> {
    const sale = await deps.log.get(saleId);
    if (!sale || !sale.invoice || sale.status !== "booked") return { ok: false, error: "not_found" };
    if (sale.hostId !== hostId) return { ok: false, error: "forbidden" };
    const round = retryRound(sale.invoice);
    if (!round) return { ok: false, error: "not_retryable" };
    const next: Sale = { ...sale, invoice: round };
    if (!(await writeIf(next, { status: "booked", invoiceStatus: sale.invoice.status }))) return { ok: true, sale: await stored(sale) };
    return { ok: true, sale: await advanceInvoice(next) };
  }

  /**
   * A declined attempt: claim the next attempt (same checkout, not cancelled), then put the amount
   * on the reader again. A request that loses the claim starts nothing.
   */
  async function retry(sale: Sale, lastError: string): Promise<Sale> {
    const claimed: Sale = { ...sale, lastError, attempt: sale.attempt + 1, checkoutId: null, status: "paying" };
    if (!(await writeIf(claimed, { status: "paying", checkoutId: sale.checkoutId, notCancelled: true }))) return stored(sale);
    claimed.attempt -= 1; // startAttempt counts it
    try {
      return await startAttempt(claimed);
    } catch (e) {
      // Nothing was charged on this attempt; without a checkout it can only end here.
      claimed.attempt += 1;
      claimed.status = "failed";
      claimed.lastError = `retry_not_started: ${e instanceof Error ? e.message : String(e)}`;
      await deps.log.update(claimed);
      return claimed;
    }
  }

  /** Advance a sale and tell the caller what SumUp said on this poll (providerStatus, not stored). */
  async function poll(saleId: string): Promise<Sale | null> {
    let seen: Sale["providerStatus"];
    const out = await advance(saleId, (s) => (seen = s));
    if (out?.status === "failed") await releaseRound(out);
    if (out && seen) out.providerStatus = seen;
    return out;
  }

  /** Advance a sale: read the payment result, auto-retry a decline, book after payment. */
  async function advance(saleId: string, onResult: (s: NonNullable<Sale["providerStatus"]>) => void): Promise<Sale | null> {
    const sale = await deps.log.get(saleId);
    if (!sale) return null;

    if (sale.status === "paying" && sale.checkoutId) {
      const checkoutId = sale.checkoutId;
      const result = await deps.payment.getResult(checkoutId);
      onResult(result.status);
      // Every transition below only applies while the sale is still on this checkout.
      const onThisCheckout: SaleCondition = { status: "paying", checkoutId };
      if (result.status === "successful") {
        const next: Sale = { ...sale, payment: { transactionCode: result.transactionCode, transactionId: result.transactionId, tipCents: result.tipCents } };
        if (result.amountCents - result.tipCents !== sale.totalCents) {
          // Never book on an amount we did not ask for: a person checks SumUp.
          next.status = "needs_repair";
          next.lastError = `amount_mismatch: paid ${result.amountCents} (tip ${result.tipCents}), expected ${sale.totalCents}`;
          if (!(await writeIf(next, onThisCheckout))) return stored(sale);
          reportRepair(next);
          return next;
        }
        next.status = "paid";
        next.paidAt = now().toISOString();
        if (!(await writeIf(next, onThisCheckout))) {
          const cur = await stored(sale);
          // Another poll moved it on (normal), or the write is broken (the 2026-12-15 bug): say which.
          if (cur.status === "paying" && cur.checkoutId === checkoutId) console.error("SumUp says paid but the sale could not be marked paid", { saleId: sale.id });
          return cur;
        }
        return claimAndBook(next);
      } else if (result.status === "failed") {
        const reason = sale.cancelRequested ? "cancelled" : result.reason;
        if (!sale.cancelRequested && result.reason === "declined" && sale.attempt < MAX_PAYMENT_ATTEMPTS) return retry(sale, reason);
        const next: Sale = { ...sale, status: "failed", lastError: reason };
        if (!(await writeIf(next, onThisCheckout))) return stored(sale);
        return next;
      } else {
        return sale;
      }
    }

    if (sale.status === "paid") return claimAndBook(sale);

    if (sale.status === "booked" && sale.order && sale.lines.some((l) => l.kind === "voucher") && !sale.vouchers.length) {
      sale.vouchers = await deps.orders.issuedVouchers(sale.order.orderId);
      if (sale.vouchers.length) await deps.log.update(sale);
    }
    if (sale.status === "booked" && invoiceDue(sale.invoice, now())) return advanceInvoice(sale);
    return sale;
  }

  /**
   * Every few minutes: finish or undo rounds whose tablet went away (crash, closed app), so no slot stays
   * closed without a payment. SumUp is always asked first; a paid sale is booked, never cancelled.
   */
  async function sweepRounds(): Promise<{ seen: number; booked: number; released: number; open: number }> {
    const t = now().getTime();
    const list = (await deps.log.openRounds?.(new Date(t - ROUND_SWEEP_MINUTES * 60_000).toISOString())) ?? [];
    const count = { seen: list.length, booked: 0, released: 0, open: 0 };
    for (const { id } of list) {
      try {
        let sale = await deps.log.get(id);
        // With a checkout: stop it on the Solo and read the result. A paid sale is booked by this poll.
        if (sale?.status === "paying" && sale.checkoutId) sale = await cancel(id);
        const giveUp = !!sale && t - Date.parse(sale.createdAt) >= ROUND_GIVE_UP_MINUTES * 60_000;
        if (sale?.status === "paying" && sale.checkoutId && !giveUp) {
          count.open++; // SumUp has no result yet: asked again on the next run
          continue;
        }
        if (sale?.status === "paying") {
          const next: Sale = { ...sale, status: "failed", lastError: "abandoned" };
          if (await writeIf(next, { status: "paying", checkoutId: sale.checkoutId })) console.warn("round abandoned", { saleId: id, checkout: !!sale.checkoutId });
        }
        sale = await poll(id);
        if (sale?.status === "booked") count.booked++;
        else if (sale?.round?.releasedAt) count.released++;
        else count.open++;
      } catch (e) {
        count.open++;
        console.error("round sweep: sale skipped", { saleId: id, message: e instanceof Error ? e.message.slice(0, 160) : "error" });
      }
    }
    return count;
  }

  /** Host taps "Annuleer" while the amount is on the reader. */
  async function cancel(saleId: string): Promise<Sale | null> {
    const sale = await deps.log.get(saleId);
    if (!sale || sale.status !== "paying" || !sale.checkoutId) return sale;
    // Mark first, so a FAILED result from the terminate is never retried as a decline
    // (SumUp reports a terminated checkout as FAILED, proven 2026-12-08).
    const marked: Sale = { ...sale, cancelRequested: true };
    // Only while still on this checkout: a poll that just settled the sale wins.
    if (!(await writeIf(marked, { status: "paying", checkoutId: sale.checkoutId }))) return stored(sale);
    await deps.payment.cancel(sale.checkoutId);
    // The final state still comes from the provider (a card may have been tapped just before).
    // Still pending: stay "paying"; the next poll settles it without a retry.
    return (await poll(saleId)) ?? sale;
  }
}

export type SaleService = ReturnType<typeof createSaleService>;
