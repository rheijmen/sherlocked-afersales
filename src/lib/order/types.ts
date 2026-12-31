import type { LocationId } from "@/config/app";
import type { CartLineInput, QuotedLine, QuoteProblem } from "./quote";
import type { InvoiceRequest, InvoiceState } from "./invoice";
import type { RoundLineInput, RoundPlan, RoundQuote, RoundState, RoundStop } from "@/lib/rounds/types";

/** email: "Ander e-mailadres"; name is required for R3 (the new Quinbook customer). */
export type Recipient = { type: "guest"; guestRef: string } | { type: "email"; email: string; name?: string };

/** What the tablet sends to start a sale. Prices are what the host saw; the server re-checks. */
export type SaleRequest = {
  hostId: string;
  location: LocationId;
  lines: CartLineInput[];
  /** Required when the cart holds a voucher. */
  recipient?: Recipient;
  /** Idempotency: the tablet generates one id per checkout, so a double tap never charges twice. */
  clientSaleId: string;
  /** The tablet's own SumUp Solo (chosen once per device). Required when there is something to pay. */
  readerId?: string;
  /** Enrolled iPad that started the sale ("Beurs 1"); set by the server from the device gate. */
  deviceName?: string;
  /** "Factuur mailen naar..." (INVOICE_EMAIL_ENABLED): sent after the sale is booked. */
  invoice?: InvoiceRequest;
};

export type SaleStatus =
  | "paying" // amount is on the reader
  | "paid" // payment successful, Quinbook order not booked yet
  | "booked" // Quinbook order + payment booked; vouchers issued (may arrive a few seconds later)
  | "failed" // declined MAX_PAYMENT_ATTEMPTS times, or cancelled: nothing charged, nothing booked
  | "needs_repair"; // paid but booking in Quinbook failed: manual fix, flagged in reports

export type Sale = {
  id: string;
  clientSaleId: string;
  createdAt: string;
  hostId: string;
  /** Host name at the time of sale (snapshot for reports; a renamed host keeps old rows readable). */
  hostName: string;
  /** Test Account sale: logged in OS as host "test-account", every line category "test". */
  testHost: boolean;
  location: LocationId;
  lines: QuotedLine[];
  /** What SumUp charges: the order (Quinbook) plus tipCents. */
  totalCents: number;
  /** Tip for the sale's host, inside totalCents; never sent to Quinbook (src/lib/order/tip.ts). */
  tipCents?: number;
  recipientEmail: string | null;
  /** Quinbook customer of the chosen guest's booking (R1); never sent to the tablet. */
  recipientCustomerId?: number | null;
  /** R3: the name typed for "Ander e-mailadres" (a new Quinbook customer); never sent to the tablet. */
  recipientName?: string | null;
  status: SaleStatus;
  attempt: number;
  /** Enrolled iPad that made the sale (device gate), or null when the gate is off. */
  deviceName?: string | null;
  /** SumUp reader this sale is paid on (the tablet's reader); null for a EUR 0.00 sale. */
  readerId: string | null;
  checkoutId: string | null;
  /** Host tapped Annuleer: a FAILED result after this is the cancel, never a decline to retry. */
  cancelRequested?: boolean;
  payment: { transactionCode: string; transactionId: string; tipCents: number } | null;
  /** Set when one request claims the Quinbook booking of a paid sale (compare-and-set, see SaleLog.updateIf). */
  bookingClaimAt?: string | null;
  /** "Factuur mailen naar...": its own step after "booked"; never changes the sale's status. */
  invoice?: InvoiceState | null;
  /**
   * What SumUp said on the poll that returned this sale (pending/successful/failed). Not stored: set on
   * the returned copy only, so the tablet never shows "laat de gast pinnen" after SumUp says paid.
   */
  providerStatus?: "pending" | "successful" | "failed";
  /** When the payment was confirmed (OS sold_at). */
  paidAt?: string | null;
  order: { orderId: number; orderNumber: string | null } | null;
  /** "Nog een ronde" sales only: booked in Quinbook BEFORE the payment; what exists there so far. */
  round?: RoundState | null;
  vouchers: IssuedVoucher[];
  lastError: string | null;
};

/** Thrown by SaleLog.create when this sale id already exists (a second, simultaneous tap). */
export class DuplicateSaleError extends Error {
  constructor(saleId: string) {
    super(`sale ${saleId} already exists`);
    this.name = "DuplicateSaleError";
  }
}

export type IssuedVoucher = { code: string; creditCents: number; validUntil: string | null };

export type BookOrderInput = {
  saleId: string;
  hostId: string;
  /** Enrolled iPad ("Beurs 1"), shown in the Quinbook order's internal info. */
  device?: string | null;
  location: LocationId;
  lines: QuotedLine[];
  recipientEmail: string | null;
  /** Quinbook customer of the chosen guest's booking (R1), resolved server-side. */
  recipientCustomerId?: number | null;
  /** R3, "Ander e-mailadres": the name typed by the host, for a new Quinbook customer. */
  recipientName?: string | null;
  amountCents: number;
  /** SumUp transaction code; null when nothing was paid (giveaway-only sale, EUR 0.00). */
  transactionCode: string | null;
};

export type BookedOrder = { orderId: number; orderNumber: string | null };

/** Why a sale cannot be booked in Quinbook yet; checked before the Solo so nobody pays for a failing booking. */
export type NotBookableReason =
  | "customer_lookup_missing" // no route switched on for this sale (R1/R2 off)
  | "voucher_needs_booked_guest" // voucher to "another email" while R3 (VOUCHER_TO_EMAIL_ENABLED) is off
  | "walkin_not_configured" // R2 on but QUINBOOK_WALKIN_CUSTOMER_ID unset
  | "players_not_bookable" // PLAYERS_ENABLED off
  | "players_mixed" // players together with another booking line (one players line per sale, tip allowed)
  | "round_not_bookable" // ROUTE2_ENABLED off
  | "round_mixed"; // a round is a sale of its own (tip allowed) until one payment over two orders is proven (P12)

/**
 * "Nog een ronde" (docs/streams/upsell.md section 8). The slot is booked before the payment, so it can never
 * be paid and then turn out to be taken. `progress` stores each step before the next one starts.
 */
export interface RoundBooker {
  enabled: boolean;
  quote(line: RoundLineInput): Promise<RoundQuote>;
  /** Coupon, cart, price check, checkout. Throws RoundStopped. */
  reserve(sale: Sale, plan: RoundPlan, progress: (patch: Partial<RoundState>) => Promise<void>): Promise<void>;
  /** Cancel the unpaid order and disable the coupon. Throws while anything is still open. */
  release(sale: Sale, plan: RoundPlan, reason: string, progress: (patch: Partial<RoundState>) => Promise<void>): Promise<void>;
  /** Payment record on the order, then the confirmation mail. */
  confirm(input: { saleId: string; orderId: number; amountCents: number; transactionCode: string }): Promise<{ orderNumber: string | null; mail: "sent" | "failed" }>;
}

export class RoundStopped extends Error {
  constructor(public stop: RoundStop) {
    super(`round_${stop.reason}`);
    this.name = "RoundStopped";
  }
}

export interface OrderBooker {
  book(input: BookOrderInput): Promise<BookedOrder>;
  /** Known booking gaps for these lines and host (null = bookable). Optional: fakes in tests can leave it out. */
  refusal?(input: { hostIsTest: boolean; lines: QuotedLine[]; guestCustomerId?: number | null; recipientEmail?: string | null }): NotBookableReason | null;
  issuedVouchers(orderId: number): Promise<IssuedVoucher[]>;
  /** false: players lines are refused before any pricing (each one would cost live Quinbook calls). */
  playersBookable?: boolean;
}

/** Our own sales log: host, payment reference, tips. Not a second source of truth. */
/**
 * What the stored sale must still look like for a compare-and-set write (security review
 * 2026-12-15: overlapping polls could book Quinbook twice or start two retries).
 */
export type SaleCondition = {
  status: SaleStatus;
  /** Stored checkoutId must equal this (null: must be empty). Omitted: not checked. */
  checkoutId?: string | null;
  /** No booking claim, or one older than this ISO time (a crashed instance). */
  unclaimedBefore?: string;
  /** Host has not tapped Annuleer. */
  notCancelled?: boolean;
  /** The stored invoice step has this status. */
  invoiceStatus?: InvoiceState["status"];
  /** No invoice claim, or one older than this ISO time. */
  invoiceUnclaimedBefore?: string;
};

/** Pure check of a SaleCondition against the stored sale (memory log, fakes, tests). */
export function matchesCondition(stored: Sale, c: SaleCondition): boolean {
  if (stored.status !== c.status) return false;
  if (c.checkoutId !== undefined && (stored.checkoutId ?? null) !== c.checkoutId) return false;
  if (c.unclaimedBefore !== undefined && (stored.bookingClaimAt ?? "") >= c.unclaimedBefore) return false;
  if (c.notCancelled && stored.cancelRequested) return false;
  if (c.invoiceStatus !== undefined && stored.invoice?.status !== c.invoiceStatus) return false;
  if (c.invoiceUnclaimedBefore !== undefined && (stored.invoice?.claimAt ?? "") >= c.invoiceUnclaimedBefore) return false;
  return true;
}

export interface SaleLog {
  create(sale: Sale): Promise<void>;
  update(sale: Sale): Promise<void>;
  /** Writes the sale only if the stored one still matches; true when written. Atomic in the OS log. */
  updateIf?(sale: Sale, cond: SaleCondition): Promise<boolean>;
  get(id: string): Promise<Sale | null>;
  findByClientSaleId(clientSaleId: string): Promise<Sale | null>;
  /** Booked sales of this host whose invoice is still pending or failed (the login notice). Optional for fakes. */
  openInvoices?(hostId: string): Promise<Sale[]>;
  /** Round sales started before this ISO time that are not finished or not cleaned up (the sweep). */
  openRounds?(before: string): Promise<Sale[]>;
}

/** Resolves a guest button (masked on the tablet) to the real email, server-side. */
export interface GuestDirectory {
  emailFor(guestRef: string): Promise<string | null>;
  /** Quinbook customer of the booking behind a guest ref (R1); optional for fakes. */
  customerFor?(guestRef: string): Promise<number | null>;
}

export type StartSaleResult =
  | { ok: true; sale: Sale }
  | { ok: false; error: "unknown_host" | "recipient_required" | "invalid_email" | "invalid_name" | "unknown_guest" | "quote_failed" | "reader_required" | "unknown_reader" | "duplicate_request"; problems?: QuoteProblem[] }
  /** Booking would fail after payment (known gap): refused before anything is logged, charged or written. */
  | { ok: false; error: "not_bookable"; reason: NotBookableReason }
  /** Total above the SumUp safety cap (SUMUP_MAX_AMOUNT_CENTS): refused before anything is logged or written. */
  | { ok: false; error: "above_cap"; capCents: number }
  | { ok: false; error: "payment_misconfigured" }
  /** "Nog een ronde": the booking could not be made; nothing was charged and whatever was made is undone. */
  | ({ ok: false; error: "round_failed" } & RoundStop)
  /** "Factuur mailen naar...": switched off, nothing to invoice (tip only), or a field is invalid. */
  | { ok: false; error: "invoice_disabled" | "invoice_not_possible" | "invoice_email" | "invoice_vat" | "invoice_country" | "invoice_field" }
  | { ok: false; error: "reader_offline" | "reader_busy" };
