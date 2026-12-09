// Payment provider interface. The sumup stream implements this for the SumUp Solo
// (Cloud API: POST /v0.1/merchants/{code}/readers/{reader_id}/checkout, result via
// webhook solo.transaction.updated or GET /v2.1/merchants/{code}/transactions?client_transaction_id=).
// See docs/streams/sumup.md S1c/S1d.

export type CheckoutRequest = {
  /** Our sale id. Goes to SumUp as affiliate.foreign_transaction_id. */
  saleId: string;
  /** 1-based attempt number (auto-retry up to MAX_PAYMENT_ATTEMPTS after a decline). */
  attempt: number;
  amountCents: number;
  currency: "EUR";
  /** Shown in SumUp Merchant Sales. */
  description: string;
  hostId: string;
  location: string;
  /** Ask for a tip on the reader. Off for vouchers (Rik: annoying at every sale). */
  tips: boolean;
  /**
   * SumUp reader (Solo) this tablet pays on, e.g. "rdr_...". The server checks it against the
   * paired readers before calling the provider. Optional only for single-reader setups that set
   * SUMUP_READER_ID; with two tablets leave that env unset so a missing readerId fails loudly.
   */
  readerId?: string;
};

export type CheckoutStarted = {
  /** Provider's id for this attempt (SumUp: client_transaction_id). */
  checkoutId: string;
};

export type PaymentResult =
  | { status: "pending" }
  | { status: "successful"; transactionCode: string; transactionId: string; amountCents: number; tipCents: number }
  | { status: "failed"; reason: "declined" | "cancelled" | "timeout" | "error"; message?: string };

export interface PaymentProvider {
  readonly name: "sumup" | "demo";
  /** Push the amount to the reader. Resolves when the provider accepted it, not when paid. */
  startCheckout(req: CheckoutRequest): Promise<CheckoutStarted>;
  /** Current state of an attempt. Must re-read from the provider, never trust a webhook body alone. */
  getResult(checkoutId: string): Promise<PaymentResult>;
  /** Stop a pending attempt on the reader (SumUp: POST .../terminate). */
  cancel(checkoutId: string): Promise<void>;
}

export class PaymentNotImplementedError extends Error {
  constructor(what: string) {
    super(`SumUp payment not implemented yet: ${what} (sumup stream)`);
    this.name = "PaymentNotImplementedError";
  }
}
