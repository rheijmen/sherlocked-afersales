import "server-only";
import { SumUpApiError, SumUpClient } from "@/lib/sumup";
import { sumUpApiKey } from "@/lib/sumup/api-key";
import type { CheckoutRequest, CheckoutStarted, PaymentProvider, PaymentResult } from "./types";
import { parseCapCents } from "./cap";

// SumUp Solo via the Cloud API, built on src/lib/sumup (sumup stream). Proven live on the
// Solo on 2026-12-08: checkout, terminate, guest cancel, auto re-send, READER_BUSY right
// after a failed attempt (~5 s). See docs/streams/sumup.md.
//
// Reader per checkout: req.readerId (one Solo per tablet). The reader id is kept inside the
// checkoutId string, so getResult and cancel always talk to the Solo that took the attempt.
//
// Env (server only): SUMUP_MERCHANT_CODE, SUMUP_READER_ID (optional fallback for a single-reader
// setup only; leave unset with two tablets), SUMUP_AFFILIATE_APP_ID,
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
  cached ??= new SumUpClient({ merchantCode: env("SUMUP_MERCHANT_CODE"), apiKey: sumUpApiKey(process.env) });
  return cached;
}

/** The same SumUp client for reader administration (pair/unpair from Settings > Solo). */
export const sumupClient = client;

// SumUp reader ids look like "rdr_0VVE0CYTCX8E5VHGQNGZA8ADGF"; checked because they go into the URL path.
const READER_ID = /^rdr_[A-Z0-9]{8,64}$/;

function readerFor(readerId: string | undefined): string {
  const id = readerId || process.env.SUMUP_READER_ID;
  if (!id) throw new Error("SumUp: no reader chosen for this tablet (readerId missing, no SUMUP_READER_ID fallback)");
  if (!READER_ID.test(id)) throw new Error(`SumUp: invalid reader id ${JSON.stringify(id)}`);
  return id;
}

/** The app stores one string per attempt; we keep the reader and both SumUp ids in it. */
function encode(readerId: string, clientTransactionId: string, checkoutId: string) {
  return `${readerId}~${clientTransactionId}~${checkoutId}`;
}
function decode(id: string): { readerId: string; ctid: string; checkoutId: string } {
  const parts = id.split("~");
  if (parts.length === 3 && parts[0].startsWith("rdr_")) {
    return { readerId: readerFor(parts[0]), ctid: parts[1], checkoutId: parts[2] };
  }
  // Older two-part ids (before per-tablet readers): only valid with the single-reader fallback.
  const [ctid, checkoutId = ""] = parts;
  return { readerId: readerFor(undefined), ctid, checkoutId };
}

export const sumupProvider: PaymentProvider = {
  name: "sumup",

  async startCheckout(req: CheckoutRequest): Promise<CheckoutStarted> {
    const cap = parseCapCents(process.env.SUMUP_MAX_AMOUNT_CENTS);
    if (cap == null) throw new Error("SUMUP_MAX_AMOUNT_CENTS is not a whole number of cents: refusing to charge");
    if (!Number.isInteger(req.amountCents) || req.amountCents < MIN_CARD_CENTS) {
      throw new Error(`amount ${req.amountCents} cents is below the card minimum of EUR 1.00`);
    }
    if (req.amountCents > cap) throw new Error(`amount ${req.amountCents} cents is above the SumUp cap (SUMUP_MAX_AMOUNT_CENTS=${cap})`);

    const readerId = readerFor(req.readerId);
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
        return { checkoutId: encode(readerId, r.clientTransactionId, r.checkoutId) };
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
    const { readerId, ctid, checkoutId } = decode(id);
    // Transactions API is the source of truth (verified, has the transaction code).
    const tx = await client().getTransaction({ clientTransactionId: ctid });
    if (tx?.status === "SUCCESSFUL") {
      return { status: "successful", transactionCode: tx.transactionCode, transactionId: tx.id, amountCents: tx.amountMinor, tipCents: tx.tipMinor };
    }
    // A guest pressing X on the Solo, a host terminate and a card decline all read FAILED in the
    // Transactions API (proven 2026-12-08); the service tells the host's cancel apart by its own flag.
    // The reader checkout has its own "cancelled" status (API docs: pending/successful/failed/cancelled):
    // when it says cancelled, it was a cancel, never a decline to retry (Rik, 2026-12-16).
    if (tx?.status === "FAILED") {
      const co = checkoutId ? await client().getReaderCheckout(readerId, checkoutId).catch(() => null) : null;
      // Evidence for Rik's "X on the Solo = cancel" (2026-12-16): on 2026-12-08 an X read FAILED, the
      // same as a decline. Log what SumUp tells us on every FAILED, to find a signal that separates the
      // two (reader checkout status, its failure reason, whether a card was presented). No card digits.
      console.info("sumup FAILED", {
        ctid,
        readerCheckout: co?.status ?? null,
        paymentStatus: co?.payment_status ?? null,
        failureReason: (co?.payment_failure_reason ?? "").slice(0, 80) || null,
        entryMode: tx.entryMode ?? null,
        cardSeen: tx.cardSeen ?? null,
      });
      return { status: "failed", reason: co?.status === "cancelled" ? "cancelled" : "declined" };
    }
    if (tx?.status === "CANCELLED") return { status: "failed", reason: "cancelled" };
    if (checkoutId) {
      const co = await client().getReaderCheckout(readerId, checkoutId).catch(() => null);
      if (co?.status === "failed") return { status: "failed", reason: "declined" };
      if (co?.status === "cancelled") return { status: "failed", reason: "cancelled" };
    }
    return { status: "pending" };
  },

  async cancel(id: string): Promise<void> {
    const { readerId } = decode(id);
    try {
      await client().terminateReaderCheckout(readerId);
    } catch (e) {
      // 422 when the reader is offline or no longer waiting for a card: the result decides.
      if (!(e instanceof SumUpApiError && e.httpStatus === 422)) throw e;
    }
  },
};

/**
 * Stop whatever checkout is open on this Solo (SumUp "Terminate a Reader Checkout"). Only works while
 * the Solo is online and waiting for the guest; SumUp gives no confirmation. Returns false on 422
 * (offline, or nothing waiting).
 */
export async function terminateReader(readerId: string): Promise<boolean> {
  try {
    await client().terminateReaderCheckout(readerFor(readerId));
    return true;
  } catch (e) {
    if (e instanceof SumUpApiError && e.httpStatus === 422) return false;
    throw e;
  }
}
