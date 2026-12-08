// Payment orchestration for the host app: one sale -> one payment session ->
// up to N checkout attempts on the Solo (auto re-send after a decline).
//
// Drive model (works on serverless):
//   - startPayment()  : host taps "Pay". Creates the session, sends attempt 1.
//   - advance()       : idempotent state step. Called by the host's browser poll
//                       (every ~2 s) AND by the webhook. It checks SumUp for a
//                       final result, applies it, and sends the next attempt.
//   - handleWebhook() : verifies our return_url token, parses the event, then
//                       calls advance(); the webhook body itself is never trusted.
//   - cancel()        : host taps "Cancel". Terminates the reader checkout.
//   - claimFulfilment / markFulfilled : book Quinbook exactly once per paid sale.
//
// Every final result is read back from SumUp's Transactions API before a
// session becomes paid, and amount + currency must match what we asked for.

import { assertChargeable } from "./amount";
import { SumUpApiError, type CreateReaderCheckoutBody, type SumUpClient } from "./client";
import type { PaymentStore } from "./store";
import type { AttemptStatus, MinorUnits, PaymentAttempt, PaymentSession, SessionView, VerifiedTransaction } from "./types";
import { buildReturnUrl, parseSoloWebhook, verifyReturnUrlToken, WebhookError } from "./webhook";

export interface PaymentServiceConfig {
  client: SumUpClient;
  store: PaymentStore;
  /** Affiliate Key (me.sumup.com > Settings > For developers > Affiliate Keys). */
  affiliate: { appId: string; key: string };
  /** Without this, results come from polling only (fine for local dev). */
  webhook?: { baseUrl: string; secret: string };
  /** Hard cap per checkout. Phase 1 default: EUR 1.00 (Rik's rule for tests). */
  maxAmountMinor: MinorUnits;
  /** Total attempts per session, including the first. Rik: 3. */
  maxAttempts?: number;
  /** No final result this long after sending: terminate the attempt. Default 180 s. */
  attemptTimeoutMs?: number;
  /** After terminate, wait this long for a result before giving up as "unknown". Default 30 s. */
  terminateGraceMs?: number;
  /** A queued attempt (reader busy/offline) gives up after this long. Default 75 s (SumUp's busy window is 60 s). */
  sendWindowMs?: number;
  /** A send lock older than this is considered stale (crashed instance). Default 20 s. */
  sendLockStaleMs?: number;
  /** Re-send also when SumUp reports the attempt as cancelled (not by the host). Default false. */
  retryOnReaderCancel?: boolean;
  /** Ask the guest for a tip on the reader. Default: no tip prompt. */
  tipRates?: [number, number, number];
  now?: () => Date;
  newId?: () => string;
  /** Structured log sink. Never receives the API key or the affiliate key. */
  log?: (event: string, data: Record<string, unknown>) => void;
}

export interface StartPaymentInput {
  saleId: string;
  hostId: string;
  readerId: string;
  amountMinor: MinorUnits;
  /** Shown in SumUp Merchant Sales, e.g. "Voucher 150". No guest data. */
  description: string;
  /** Allow a new session after a previous one for this sale ended "unknown" (a person checked SumUp). */
  overrideUnknown?: boolean;
}

export class PaymentError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_FOUND" | "UNRESOLVED_PREVIOUS_PAYMENT" | "ALREADY_PAID" | "CONFLICT" | "BAD_CLAIM",
  ) {
    super(message);
    this.name = "PaymentError";
  }
}

const ACTIVE = new Set(["sending", "waiting", "retrying"]);
const SAFE_ID = /^[A-Za-z0-9._:-]{1,64}$/;

type Outcome =
  | { kind: "success"; tx: VerifiedTransaction }
  | { kind: "failed"; reason?: string; tx?: VerifiedTransaction }
  | { kind: "cancelled"; reason?: string; tx?: VerifiedTransaction }
  | { kind: "none" };

export class PaymentService {
  private readonly c: Required<
    Omit<PaymentServiceConfig, "webhook" | "tipRates" | "log">
  > & Pick<PaymentServiceConfig, "webhook" | "tipRates" | "log">;

  constructor(cfg: PaymentServiceConfig) {
    if (!cfg.affiliate?.appId || !cfg.affiliate?.key) throw new Error("PaymentService: affiliate appId and key are required");
    this.c = {
      maxAttempts: 3,
      attemptTimeoutMs: 180_000,
      terminateGraceMs: 30_000,
      sendWindowMs: 75_000,
      sendLockStaleMs: 20_000,
      retryOnReaderCancel: false,
      now: () => new Date(),
      newId: () => crypto.randomUUID(),
      ...cfg,
    };
  }

  // ---------------------------------------------------------------- public API

  async startPayment(input: StartPaymentInput): Promise<SessionView> {
    assertChargeable(input.amountMinor, this.c.maxAmountMinor);
    for (const [k, v] of [["saleId", input.saleId], ["hostId", input.hostId]] as const) {
      // These go into foreign_transaction_id and affiliate tags: printable ASCII, short.
      if (!SAFE_ID.test(v)) throw new Error(`${k} must match ${SAFE_ID}`);
    }

    const prev = await this.c.store.getLatestBySale(input.saleId);
    if (prev) {
      if (ACTIVE.has(prev.status)) return this.advance(prev.id); // double tap: same session
      if (prev.status === "paid") throw new PaymentError(`sale ${input.saleId} is already paid`, "ALREADY_PAID");
      if (prev.status === "unknown" && !input.overrideUnknown) {
        throw new PaymentError(
          `previous payment for sale ${input.saleId} has an unknown result; check SumUp before charging again`,
          "UNRESOLVED_PREVIOUS_PAYMENT",
        );
      }
    }

    const now = this.iso();
    const id = this.c.newId();
    const session: PaymentSession = {
      id,
      saleId: input.saleId,
      hostId: input.hostId,
      readerId: input.readerId,
      amountMinor: input.amountMinor,
      currency: "EUR",
      description: input.description.slice(0, 100),
      status: "sending",
      attempts: [this.newAttempt(input.saleId, id, 1, now)],
      maxAttempts: this.c.maxAttempts,
      cancelRequested: false,
      createdAt: now,
      updatedAt: now,
    };
    await this.c.store.insert(session);
    this.log("session.created", { sessionId: id, saleId: input.saleId, hostId: input.hostId, amountMinor: input.amountMinor });
    return this.advance(id);
  }

  /** One idempotent step of the state machine. Safe to call often and concurrently. */
  async advance(sessionId: string): Promise<SessionView> {
    for (let guard = 0; guard < 4; guard++) {
      const s = await this.mustGet(sessionId);
      if (!ACTIVE.has(s.status)) return this.view(s);
      const a = s.attempts[s.attempts.length - 1];

      if (a.status === "queued") {
        if (s.cancelRequested) {
          await this.save(s, (x) => {
            this.last(x).status = "cancelled";
            this.last(x).finishedAt = this.iso();
            x.status = "cancelled";
          });
          continue;
        }
        const sent = await this.trySend(s);
        if (sent === "conflict") continue;
        return this.view((await this.c.store.get(sessionId))!);
      }

      if (a.status === "pending") {
        const outcome = await this.checkOutcome(s, a);
        if (outcome.kind === "none") {
          await this.handleNoResult(s, a);
          return this.view((await this.c.store.get(sessionId))!);
        }
        const applied = await this.applyOutcome(s, outcome);
        if (!applied) continue; // concurrent change, re-read
        continue; // loop once more: a retry attempt may need sending now
      }
      return this.view(s);
    }
    return this.view(await this.mustGet(sessionId));
  }

  async getView(sessionId: string): Promise<SessionView> {
    return this.view(await this.mustGet(sessionId));
  }

  /**
   * Webhook entry point. Returns an HTTP status to answer SumUp with:
   * 200 for anything we accepted or can safely ignore, 401 for a bad token,
   * 400 for a malformed body. Never throws for expected cases.
   */
  async handleWebhook(requestUrl: string, rawBody: string): Promise<{ httpStatus: number; sessionId?: string }> {
    try {
      let tokenSession: string | undefined;
      if (this.c.webhook) tokenSession = (await verifyReturnUrlToken(requestUrl, this.c.webhook.secret)).sessionId;
      const ev = parseSoloWebhook(rawBody, this.c.client.merchantCode);
      const s = await this.c.store.getByClientTransactionId(ev.payload.client_transaction_id);
      if (!s || (tokenSession && s.id !== tokenSession)) {
        this.log("webhook.unmatched", { ctid: ev.payload.client_transaction_id });
        return { httpStatus: 200 };
      }
      this.log("webhook.received", { sessionId: s.id, hint: ev.payload.status });
      await this.advance(s.id); // re-verifies by API; the body is only a trigger
      return { httpStatus: 200, sessionId: s.id };
    } catch (e) {
      if (e instanceof WebhookError) {
        this.log("webhook.rejected", { code: e.code });
        return { httpStatus: e.code === "BAD_TOKEN" ? 401 : e.code === "WRONG_MERCHANT" ? 403 : 400 };
      }
      // Transient (SumUp API down): answer 500 so SumUp retries the webhook.
      this.log("webhook.error", { message: String((e as Error)?.message ?? e) });
      return { httpStatus: 500 };
    }
  }

  /** Host cancels. The final state follows from SumUp (a terminated checkout reports failed). */
  async cancel(sessionId: string): Promise<SessionView> {
    let s = await this.mustGet(sessionId);
    if (!ACTIVE.has(s.status)) return this.view(s);
    const ok = await this.save(s, (x) => {
      x.cancelRequested = true;
    });
    if (!ok) return this.cancel(sessionId);
    s = await this.mustGet(sessionId);
    const a = this.last(s);
    if (a.status === "pending") await this.terminate(s, a, "host_cancel");
    return this.advance(sessionId);
  }

  /**
   * Atomically claims the right to fulfil (book Quinbook, issue the voucher).
   * Returns null if the session is not paid or someone already claimed it.
   */
  async claimFulfilment(
    sessionId: string,
  ): Promise<{ claimToken: string; transactionCode: string; transactionId: string; hostId: string; saleId: string; amountMinor: MinorUnits } | null> {
    for (let i = 0; i < 4; i++) {
      const s = await this.mustGet(sessionId);
      if (s.status !== "paid" || s.fulfilment) return null;
      const token = this.c.newId();
      const ok = await this.save(s, (x) => {
        x.fulfilment = { claimedAt: this.iso(), claimToken: token };
      });
      if (ok) {
        const a = this.last(s);
        return {
          claimToken: token,
          transactionCode: a.transactionCode!,
          transactionId: a.transactionId!,
          hostId: s.hostId,
          saleId: s.saleId,
          amountMinor: s.amountMinor,
        };
      }
    }
    throw new PaymentError("could not claim fulfilment (contention)", "CONFLICT");
  }

  async markFulfilled(sessionId: string, claimToken: string, reference: string): Promise<void> {
    for (let i = 0; i < 4; i++) {
      const s = await this.mustGet(sessionId);
      if (!s.fulfilment || s.fulfilment.claimToken !== claimToken) throw new PaymentError("claim token mismatch", "BAD_CLAIM");
      if (s.fulfilment.fulfilledAt) return;
      const ok = await this.save(s, (x) => {
        x.fulfilment = { ...x.fulfilment!, fulfilledAt: this.iso(), reference };
      });
      if (ok) return;
    }
    throw new PaymentError("could not mark fulfilled (contention)", "CONFLICT");
  }

  // ---------------------------------------------------------------- internals

  private newAttempt(saleId: string, sessionId: string, n: number, now: string): PaymentAttempt {
    // Unique per attempt (SumUp: unique per merchant, <= 128 chars, printable ASCII).
    return { n, status: "queued", foreignTransactionId: `${saleId}.${sessionId.slice(0, 8)}.${n}`, createdAt: now };
  }

  private async trySend(s: PaymentSession): Promise<"sent" | "queued" | "failed" | "conflict" | "locked"> {
    const a = this.last(s);
    const now = this.c.now().getTime();

    // Queued too long (reader offline or busy): stop.
    if (now - Date.parse(a.createdAt) > this.c.sendWindowMs) {
      const ok = await this.save(s, (x) => {
        const l = this.last(x);
        l.status = "failed";
        l.finishedAt = this.iso();
        x.status = "failed";
        x.errorCode = l.lastSendError ?? "SEND_TIMEOUT";
      });
      return ok ? "failed" : "conflict";
    }

    // Send lock, so only one instance calls create-checkout for this attempt.
    if (a.sendingSince && now - Date.parse(a.sendingSince) < this.c.sendLockStaleMs) return "locked";
    if (a.sendingSince) {
      // Stale lock: a previous send may have reached SumUp. Adopt it if so.
      const tx = await this.c.client.getTransaction({ foreignTransactionId: a.foreignTransactionId }).catch(() => null);
      if (tx) {
        const ok = await this.save(s, (x) => {
          const l = this.last(x);
          l.status = "pending";
          l.clientTransactionId = tx.clientTransactionId;
          l.sentAt = l.sendingSince;
          x.status = "waiting";
        });
        return ok ? "sent" : "conflict";
      }
    }
    const lockAt = this.iso();
    if (!(await this.save(s, (x) => void (this.last(x).sendingSince = lockAt)))) return "conflict";
    const locked = await this.mustGet(s.id);

    const body: CreateReaderCheckoutBody = {
      total_amount: { currency: "EUR", minor_unit: 2, value: locked.amountMinor },
      description: locked.description,
      affiliate: {
        app_id: this.c.affiliate.appId,
        key: this.c.affiliate.key,
        foreign_transaction_id: a.foreignTransactionId,
        tags: { host_id: locked.hostId, sale_id: locked.saleId, session_id: locked.id, attempt: String(a.n) },
      },
    };
    if (this.c.webhook) body.return_url = await buildReturnUrl(this.c.webhook.baseUrl, this.c.webhook.secret, locked.id, a.n);
    if (this.c.tipRates) body.tip_rates = this.c.tipRates;

    try {
      const r = await this.c.client.createReaderCheckout(locked.readerId, body);
      await this.saveRetrying(locked.id, (x) => {
        const l = this.last(x);
        l.status = "pending";
        l.checkoutId = r.checkoutId;
        l.clientTransactionId = r.clientTransactionId;
        l.sentAt = this.iso();
        l.lastSendError = undefined;
        x.status = "waiting";
      });
      this.log("attempt.sent", { sessionId: locked.id, attempt: a.n, ctid: r.clientTransactionId });
      return "sent";
    } catch (e) {
      const type = e instanceof SumUpApiError ? e.type : undefined;
      const transient = type === "READER_BUSY" || type === "READER_OFFLINE" || !(e instanceof SumUpApiError) || e.httpStatus >= 500;
      await this.saveRetrying(locked.id, (x) => {
        const l = this.last(x);
        l.sendingSince = undefined;
        l.lastSendError = type ?? (e instanceof SumUpApiError ? `HTTP_${e.httpStatus}` : "NETWORK");
        if (!transient) {
          // 400 invalid affiliate key, 422 validation, 401/403/404: configuration problem, no retry.
          l.status = "failed";
          l.finishedAt = this.iso();
          x.status = "failed";
          x.errorCode = l.lastSendError;
        }
      });
      this.log("attempt.send_error", { sessionId: locked.id, attempt: a.n, type: type ?? String(e), transient });
      return transient ? "queued" : "failed";
    }
  }

  /** Reads the result of a pending attempt from SumUp. Transactions API is authoritative. */
  private async checkOutcome(s: PaymentSession, a: PaymentAttempt): Promise<Outcome> {
    if (!a.clientTransactionId) return { kind: "none" };
    const tx = await this.c.client.getTransaction({ clientTransactionId: a.clientTransactionId });
    if (tx) {
      if (tx.status === "SUCCESSFUL") {
        if (tx.amountMinor !== s.amountMinor || tx.currency !== s.currency) {
          // Should never happen. Do not fulfil; a person must look.
          this.log("attempt.amount_mismatch", { sessionId: s.id, expected: s.amountMinor, got: tx.amountMinor, currency: tx.currency });
          return { kind: "failed", reason: "AMOUNT_MISMATCH", tx };
        }
        return { kind: "success", tx };
      }
      if (tx.status === "FAILED") return { kind: "failed", tx };
      if (tx.status === "CANCELLED") return { kind: "cancelled", tx };
    }
    if (a.checkoutId) {
      const co = await this.c.client.getReaderCheckout(s.readerId, a.checkoutId).catch(() => null);
      if (co?.status === "failed") return { kind: "failed", reason: co.payment_failure_reason ?? undefined };
      if (co?.status === "cancelled") return { kind: "cancelled", reason: co.payment_failure_reason ?? undefined };
      // co.status === "successful" without a transaction yet: wait for the transaction (we need its code).
    }
    return { kind: "none" };
  }

  private async handleNoResult(s: PaymentSession, a: PaymentAttempt): Promise<void> {
    const now = this.c.now().getTime();
    const sentAt = Date.parse(a.sentAt ?? a.createdAt);
    if (!a.terminateSentAt && now - sentAt > this.c.attemptTimeoutMs) {
      await this.terminate(s, a, "timeout");
      return;
    }
    if (a.terminateSentAt && now - Date.parse(a.terminateSentAt) > this.c.terminateGraceMs) {
      // Last look by our own reference before giving up.
      const tx = await this.c.client.getTransaction({ foreignTransactionId: a.foreignTransactionId }).catch(() => null);
      if (tx && tx.status === "SUCCESSFUL" && tx.amountMinor === s.amountMinor) {
        await this.applyOutcome(s, { kind: "success", tx });
        return;
      }
      await this.save(s, (x) => {
        const l = this.last(x);
        l.status = "unknown";
        l.finishedAt = this.iso();
        x.status = "unknown";
      });
      this.log("attempt.unknown", { sessionId: s.id, attempt: a.n });
    }
  }

  private async terminate(s: PaymentSession, a: PaymentAttempt, why: "host_cancel" | "timeout"): Promise<void> {
    try {
      await this.c.client.terminateReaderCheckout(s.readerId);
    } catch (e) {
      // 422 READER_OFFLINE or not waiting for card: nothing to stop on the device.
      this.log("attempt.terminate_error", { sessionId: s.id, attempt: a.n, type: e instanceof SumUpApiError ? e.type : String(e) });
    }
    await this.saveRetrying(s.id, (x) => {
      const l = this.last(x);
      if (l.n === a.n && !l.terminateSentAt) l.terminateSentAt = this.iso();
    });
    this.log("attempt.terminate_sent", { sessionId: s.id, attempt: a.n, why });
  }

  private async applyOutcome(s: PaymentSession, o: Exclude<Outcome, { kind: "none" }>): Promise<boolean> {
    const ok = await this.save(s, (x) => {
      const l = this.last(x);
      const status: AttemptStatus = o.kind === "success" ? "successful" : o.kind;
      l.status = status;
      l.finishedAt = this.iso();
      if (o.tx) {
        l.transactionId = o.tx.id;
        l.transactionCode = o.tx.transactionCode;
      }
      if (o.kind !== "success" && o.reason) l.failureReason = o.reason.slice(0, 300);

      if (o.kind === "success") {
        // Money moved. Even if the host pressed cancel in the same second, the sale is paid.
        x.status = "paid";
        return;
      }
      const hostCancelled = x.cancelRequested;
      const canRetry =
        !hostCancelled &&
        o.reason !== "AMOUNT_MISMATCH" &&
        (o.kind === "failed" || this.c.retryOnReaderCancel) &&
        x.attempts.length < x.maxAttempts;
      if (canRetry) {
        x.attempts.push(this.newAttempt(x.saleId, x.id, x.attempts.length + 1, this.iso()));
        x.status = "retrying";
      } else {
        x.status = hostCancelled ? "cancelled" : "failed";
        if (o.reason === "AMOUNT_MISMATCH") x.errorCode = "AMOUNT_MISMATCH";
      }
    });
    if (ok) this.log("attempt.result", { sessionId: s.id, attempt: this.last(s).n, kind: o.kind, txCode: o.tx?.transactionCode });
    return ok;
  }

  private view(s: PaymentSession): SessionView {
    const a = this.last(s);
    const map: Record<string, SessionView["messageCode"]> = {
      sending: a.lastSendError === "READER_OFFLINE" ? "READER_OFFLINE" : "SENDING",
      waiting: "TAP_CARD",
      retrying: "DECLINED_RETRYING",
      paid: "PAID",
      failed: s.errorCode && s.errorCode !== "AMOUNT_MISMATCH" ? (s.errorCode === "READER_OFFLINE" ? "READER_OFFLINE" : "SETUP_ERROR") : "DECLINED_FINAL",
      cancelled: "CANCELLED",
      unknown: "CHECK_READER",
    };
    if (s.status === "failed" && s.errorCode === "AMOUNT_MISMATCH") map.failed = "CHECK_READER";
    return {
      id: s.id,
      saleId: s.saleId,
      status: s.status,
      attempt: a.n,
      maxAttempts: s.maxAttempts,
      amountMinor: s.amountMinor,
      transactionCode: s.status === "paid" ? a.transactionCode : undefined,
      messageCode: map[s.status],
    };
  }

  private last(s: PaymentSession): PaymentAttempt {
    return s.attempts[s.attempts.length - 1];
  }

  private iso(): string {
    return this.c.now().toISOString();
  }

  private async mustGet(id: string): Promise<PaymentSession> {
    const s = await this.c.store.get(id);
    if (!s) throw new PaymentError(`session ${id} not found`, "NOT_FOUND");
    return s;
  }

  /** Optimistic write of a mutated copy. False if someone else wrote first. */
  private async save(s: PaymentSession, mutate: (x: PaymentSession) => void): Promise<boolean> {
    const next = structuredClone(s);
    mutate(next);
    let ts = this.iso();
    if (ts <= s.updatedAt) ts = new Date(Date.parse(s.updatedAt) + 1).toISOString(); // strictly increasing
    next.updatedAt = ts;
    return this.c.store.update(next, s.updatedAt);
  }

  /** Re-read and retry a mutation on conflict (for writes that must land, e.g. after a SumUp call). */
  private async saveRetrying(id: string, mutate: (x: PaymentSession) => void): Promise<void> {
    for (let i = 0; i < 6; i++) {
      if (await this.save(await this.mustGet(id), mutate)) return;
    }
    throw new PaymentError(`could not save session ${id} (contention)`, "CONFLICT");
  }

  private log(event: string, data: Record<string, unknown>) {
    this.c.log?.(event, data);
  }
}
