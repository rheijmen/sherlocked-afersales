// Shared types for the SumUp Solo (Cloud API) payment module.
// Framework-agnostic: no Next.js, no Node-only imports. Server-side only.

/** Amount in minor units (cents). EUR only in this project. */
export type MinorUnits = number;

/**
 * Lifecycle of one payment session (one sale = one session).
 *
 *   sending   -> attempt is being created on the reader (or queued: reader busy)
 *   waiting   -> reader accepted the checkout, waiting for the guest's card
 *   retrying  -> an attempt was declined, the next attempt is being sent
 *   paid      -> SumUp confirmed SUCCESSFUL (verified by API). Fulfil once.
 *   failed    -> all attempts declined (max reached) or a hard error
 *   cancelled -> the host cancelled; reader terminated, nothing charged
 *   unknown   -> no final result in time; money may or may not have moved.
 *                Never fulfil and never auto-retry from here: a person checks.
 */
export type SessionStatus =
  | "sending"
  | "waiting"
  | "retrying"
  | "paid"
  | "failed"
  | "cancelled"
  | "unknown";

export type AttemptStatus =
  | "queued" // not yet accepted by SumUp (e.g. READER_BUSY), will be sent on next advance()
  | "pending" // accepted by SumUp, no final result yet
  | "successful"
  | "failed"
  | "cancelled" // checkout reported cancelled (terminated or timed out on the reader)
  | "unknown";

export interface PaymentAttempt {
  /** 1-based attempt number within the session. */
  n: number;
  status: AttemptStatus;
  /** Our reference sent as affiliate.foreign_transaction_id. Unique per attempt. */
  foreignTransactionId: string;
  /** From SumUp's create-checkout response. */
  checkoutId?: string;
  /** From SumUp's create-checkout response; matches the webhook. */
  clientTransactionId?: string;
  /** From the verified SumUp transaction (Transactions API). */
  transactionId?: string;
  transactionCode?: string;
  /** Free text from SumUp. Log only, never show to the guest, never match on it. */
  failureReason?: string;
  createdAt: string;
  /** Send lock: set by the one instance that calls create-checkout for this attempt. */
  sendingSince?: string;
  sentAt?: string;
  /** Last create-checkout error type while queued (READER_BUSY, READER_OFFLINE). */
  lastSendError?: string;
  /** Set when we asked the reader to terminate this attempt (host cancel or timeout). */
  terminateSentAt?: string;
  finishedAt?: string;
}

export interface PaymentSession {
  /** Our id for this payment session. */
  id: string;
  /** Our sale id (the cart/order in the host app). One active session per sale. */
  saleId: string;
  /** Host who started the sale (commission attribution). */
  hostId: string;
  readerId: string;
  amountMinor: MinorUnits;
  currency: "EUR";
  /** Shown in SumUp Merchant Sales. No guest data. */
  description: string;
  status: SessionStatus;
  attempts: PaymentAttempt[];
  maxAttempts: number;
  cancelRequested: boolean;
  /** Error code when status is failed for a non-decline reason (setup, reader offline). */
  errorCode?: string;
  /**
   * Idempotency for fulfilment (booking the Quinbook order / issuing the voucher).
   * Set exactly once by claimFulfilment(); the caller then books Quinbook and
   * calls markFulfilled() with the Quinbook order reference.
   */
  fulfilment?: { claimedAt: string; claimToken: string; fulfilledAt?: string; reference?: string };
  createdAt: string;
  updatedAt: string;
}

/** What the host UI needs to render. Safe to send to the browser. */
export interface SessionView {
  id: string;
  saleId: string;
  status: SessionStatus;
  attempt: number;
  maxAttempts: number;
  amountMinor: MinorUnits;
  transactionCode?: string;
  /** Short, host-facing message (Dutch/English is the app's job; this is a code). */
  messageCode:
    | "SENDING"
    | "TAP_CARD"
    | "DECLINED_RETRYING"
    | "PAID"
    | "DECLINED_FINAL"
    | "CANCELLED"
    | "CHECK_READER"
    | "READER_OFFLINE"
    | "SETUP_ERROR";
}

/** Final status of a SumUp transaction as read from the Transactions API. */
export interface VerifiedTransaction {
  id: string;
  transactionCode: string;
  status: "SUCCESSFUL" | "FAILED" | "CANCELLED" | "PENDING" | string;
  amountMinor: MinorUnits;
  /** Tip included in amountMinor (0 when no tip prompt). */
  tipMinor: MinorUnits;
  currency: string;
  foreignTransactionId?: string;
  clientTransactionId?: string;
  /** How the card was read (e.g. "contactless"); absent when no card was presented. Diagnostics only. */
  entryMode?: string;
  /** A card was presented (the transaction carries card details). Diagnostics only; no digits kept. */
  cardSeen?: boolean;
}
