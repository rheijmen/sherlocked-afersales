import "server-only";
import { SumUpApiError, SumUpClient } from "@/lib/sumup";
import type { CheckoutRequest, CheckoutStarted, PaymentProvider, PaymentResult } from "./types";

// SumUp Solo via the Cloud API, built on src/lib/sumup (sumup stream). Proven live on the
// Solo on 2026-12-08: checkout, terminate, guest cancel, auto re-send, READER_BUSY right
// after a failed attempt (~5 s). See docs/streams/sumup.md.
//
// Env (server only): SUMUP_MERCHANT_CODE, SUMUP_READER_ID, SUMUP_AFFILIATE_APP_ID,
// SUMUP_AFFILIATE_KEY, SUMUP_API_KEY (optional where a proxy injects it; required on Vercel),
// SUMUP_MAX_AMOUNT_CENTS (safety cap per checkout, default 100 = EUR 1.00 until Rik raises it).

const MIN_CARD_CENTS = 100; // SumUp declines card payments below EUR 1.00 (proven 2026-12-08)
const BUSY_RETRY_MS = 2_000;
const BUSY_MAX_WAIT_MS = 14_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function env(name: string): string {
  const v = process.env[name];
  if (!v) throw new Error(`SumUp not configured: ${name} missing`);
  return v;
}

let cached: SumUpClient | null = null;
function client(): SumUpClient {
  cached ??= new SumUpClient({ merchantCode: env("SUMUP_MERCHANT_CODE"), apiKey: process.env.SUMUP_API_KEY || undefined });
  return cached;
}

/** The app stores one string per attempt; we keep both SumUp ids in it. */
function encode(clientTransactionId: string, checkoutId: string) {
  return `${clientTransactionId}~${checkoutId}`;
}
function decode(id: string): { ctid: string; checkoutId: string } {
  const [ctid, checkoutId = ""] = id.split("~");
  return { ctid, checkoutId };
}

export const sumupProvider: PaymentProvider = {
  name: "sumup",

  async startCheckout(req: CheckoutRequest): Promise<CheckoutStarted> {
    const cap = Number(process.env.SUMUP_MAX_AMOUNT_CENTS ?? 100);
    if (!Number.isInteger(req.amountCents) || req.amountCents < MIN_CARD_CENTS) {
      throw new Error(`amount ${req.amountCents} cents is below the card minimum of EUR 1.00`);
    }
    if (req.amountCents > cap) throw new Error(`amount ${req.amountCents} cents is above the SumUp cap (SUMUP_MAX_AMOUNT_CENTS=${cap})`);

    const readerId = env("SUMUP_READER_ID");
    const body = {
      total_amount: { currency: "EUR" as const, minor_unit: 2 as const, value: req.amountCents },
      description: req.description.slice(0, 100),
      affiliate: {
        app_id: env("SUMUP_AFFILIATE_APP_ID"),
        key: env("SUMUP_AFFILIATE_KEY"),
        // Unique per attempt (SumUp: unique per merchant, <= 128 chars).
        foreign_transaction_id: `${req.saleId}.${req.attempt}`,
        tags: { host_id: req.hostId, sale_id: req.saleId, location: req.location, attempt: String(req.attempt) },
      },
      ...(req.tips ? { tip_rates: [0.05, 0.1, 0.15] as [number, number, number] } : {}),
    };

    // Right after a failed attempt the Solo answers READER_BUSY for a few seconds: wait it out.
    const started = Date.now();
    for (;;) {
      try {
        const r = await client().createReaderCheckout(readerId, body);
        return { checkoutId: encode(r.clientTransactionId, r.checkoutId) };
      } catch (e) {
        if (e instanceof SumUpApiError && e.type === "READER_BUSY" && Date.now() - started < BUSY_MAX_WAIT_MS) {
          await sleep(BUSY_RETRY_MS);
          continue;
        }
        throw e;
      }
    }
  },

  async getResult(id: string): Promise<PaymentResult> {
    const { ctid, checkoutId } = decode(id);
    // Transactions API is the source of truth (verified, has the transaction code).
    const tx = await client().getTransaction({ clientTransactionId: ctid });
    if (tx?.status === "SUCCESSFUL") {
      return { status: "successful", transactionCode: tx.transactionCode, transactionId: tx.id, amountCents: tx.amountMinor, tipCents: tx.tipMinor };
    }
    // A guest pressing X on the Solo, a host terminate and a card decline all read FAILED
    // (proven 2026-12-08); the service tells them apart by its own cancel flag.
    if (tx?.status === "FAILED") return { status: "failed", reason: "declined" };
    if (tx?.status === "CANCELLED") return { status: "failed", reason: "cancelled" };
    if (checkoutId) {
      const co = await client().getReaderCheckout(env("SUMUP_READER_ID"), checkoutId).catch(() => null);
      if (co?.status === "failed") return { status: "failed", reason: "declined" };
      if (co?.status === "cancelled") return { status: "failed", reason: "cancelled" };
    }
    return { status: "pending" };
  },

  async cancel(_id: string): Promise<void> {
    try {
      await client().terminateReaderCheckout(env("SUMUP_READER_ID"));
    } catch (e) {
      // 422 when the reader is offline or no longer waiting for a card: the result decides.
      if (!(e instanceof SumUpApiError && e.httpStatus === 422)) throw e;
    }
  },
};
