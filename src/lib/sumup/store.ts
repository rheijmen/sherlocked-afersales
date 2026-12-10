// Persistence interface for payment sessions, plus an in-memory version for
// tests and local development. Production needs a shared store (Postgres,
// Vercel KV/Upstash, ...): serverless functions do not share memory, and the
// webhook, the poll and the host's browser hit different instances.
//
// The one hard requirement is claimFulfilment(): it must be atomic
// (compare-and-set), so that a webhook and a poll arriving at the same time
// cannot both book the Quinbook order. In SQL:
//   UPDATE payment_session SET fulfilment_claimed_at = now(), claim_token = $2
//   WHERE id = $1 AND status = 'paid' AND fulfilment_claimed_at IS NULL
//   RETURNING id;

import type { PaymentSession } from "./types";

export interface PaymentStore {
  get(id: string): Promise<PaymentSession | null>;
  /** The most recent session for a sale (any status). */
  getLatestBySale(saleId: string): Promise<PaymentSession | null>;
  /** Finds the session that owns an attempt with this SumUp client_transaction_id. */
  getByClientTransactionId(clientTransactionId: string): Promise<PaymentSession | null>;
  insert(session: PaymentSession): Promise<void>;
  /**
   * Optimistic update: writes `next` only if the stored updatedAt equals
   * `expectedUpdatedAt`. Returns false on a concurrent change (caller re-reads).
   */
  update(next: PaymentSession, expectedUpdatedAt: string): Promise<boolean>;
}

export class InMemoryPaymentStore implements PaymentStore {
  private readonly rows = new Map<string, PaymentSession>();

  async get(id: string) {
    const s = this.rows.get(id);
    return s ? structuredClone(s) : null;
  }

  async getLatestBySale(saleId: string) {
    let best: PaymentSession | null = null;
    for (const s of this.rows.values()) {
      if (s.saleId === saleId && (!best || s.createdAt >= best.createdAt)) best = s;
    }
    return best ? structuredClone(best) : null;
  }

  async getByClientTransactionId(ctid: string) {
    for (const s of this.rows.values()) {
      if (s.attempts.some((a) => a.clientTransactionId === ctid)) return structuredClone(s);
    }
    return null;
  }

  async insert(session: PaymentSession) {
    if (this.rows.has(session.id)) throw new Error(`duplicate session ${session.id}`);
    this.rows.set(session.id, structuredClone(session));
  }

  async update(next: PaymentSession, expectedUpdatedAt: string) {
    const cur = this.rows.get(next.id);
    if (!cur || cur.updatedAt !== expectedUpdatedAt) return false;
    this.rows.set(next.id, structuredClone(next));
    return true;
  }
}
