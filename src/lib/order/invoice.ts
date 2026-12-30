// "Factuur mailen naar..." (Rik, 2026-12-16; INVOICE_EMAIL_ENABLED, default off). Pure helpers.
//
// After a sale is booked, Quinbook sends the order's invoice to an address the host typed:
//   PATCH /v2/order/{iOrder}/recipient   only when company fields were given (updateCustomerRecord:false:
//                                        only this order changes, never the Quinbook contact)
//   POST  /v2/order/{iOrder}/resend-invoice {recipient:"external", emailAddress}, only after the PATCH succeeded
// Proven live by the quinbook stream (order 11942902, 2026-12-16): the PATCH re-creates the invoice
// asynchronously, so a resend right after answers 409 ERR_9999 "Invoice document is not yet available"
// (~15 s). That answer means "still waiting": retried on the paid screen's poll with backoff. The sale
// always stands: an invoice that cannot be sent never touches the sale's status.

import { maskEmail } from "@/lib/format";

/** What the tablet sends. Email required; the rest optional. No person name (not printed on the invoice). */
export type InvoiceRequest = {
  email: string;
  companyName?: string;
  vatId?: string;
  address?: string;
  zip?: string;
  city?: string;
  /** ISO 3166-1 alpha-2, e.g. "NL". Defaults to NL when an address is given. */
  country?: string;
};

/** Fields for PATCH recipient, by Quinbook's names. Only filled ones are sent (merge-patch). */
export type InvoiceRecipient = { companyName?: string; ustId?: string; address1?: string; zip?: string; city?: string; country?: string };

export type InvoiceState = {
  status: "pending" | "sent" | "failed";
  /** Full address until sent (needed for a retry); then null, and only `to` (masked) stays. */
  email: string | null;
  to: string;
  /** Company fields until sent; then null. Never written to OS columns, only to the in-flight state. */
  recipient: InvoiceRecipient | null;
  recipientPatched: boolean;
  /** Automatic tries in the current round (409 "not yet available" and the first try). */
  autoAttempts: number;
  /** Host taps on "Opnieuw versturen" / the login notice. */
  manualRetries: number;
  roundStartedAt: string | null;
  nextAttemptAt: string | null;
  claimAt: string | null;
  lastError: string | null;
  sentAt: string | null;
};

export const INVOICE_BACKOFF_S = [5, 10, 20, 30];
/** A round gives up after this long of "not yet available": then failed, and the host can retry. */
export const INVOICE_ROUND_MS = 65_000;
/** An invoice claim older than this belongs to a crashed request and is taken over. */
export const INVOICE_CLAIM_STALE_MS = 30_000;
export const INVOICE_MAX_MANUAL_RETRIES = 3;

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const clean = (v: unknown, max: number): string | undefined => {
  if (typeof v !== "string") return undefined;
  const s = v.trim().replace(/\s+/g, " ");
  return s ? s.slice(0, max) : undefined;
};

export type InvoiceProblem = "invoice_email" | "invoice_vat" | "invoice_country" | "invoice_field";

/** Validates and normalises the tablet's input. Pure. */
export function parseInvoiceRequest(raw: unknown): { ok: true; email: string; recipient: InvoiceRecipient | null } | { ok: false; problem: InvoiceProblem } {
  if (!raw || typeof raw !== "object") return { ok: false, problem: "invoice_email" };
  const r = raw as Record<string, unknown>;
  const email = typeof r.email === "string" ? r.email.trim() : "";
  if (!EMAIL_RE.test(email) || email.length > 120) return { ok: false, problem: "invoice_email" };
  for (const [k, max] of [["companyName", 100], ["vatId", 20], ["address", 100], ["zip", 12], ["city", 60], ["country", 2]] as const) {
    if (typeof r[k] === "string" && (r[k] as string).trim().length > max) return { ok: false, problem: k === "vatId" ? "invoice_vat" : k === "country" ? "invoice_country" : "invoice_field" };
  }
  const vat = clean(r.vatId, 20)?.replace(/[\s.]/g, "").toUpperCase();
  if (vat && !/^[A-Z]{2}[A-Z0-9]{2,14}$/.test(vat)) return { ok: false, problem: "invoice_vat" };
  const address = clean(r.address, 100);
  const zip = clean(r.zip, 12);
  const city = clean(r.city, 60);
  let country = clean(r.country, 2)?.toUpperCase();
  if (country && !/^[A-Z]{2}$/.test(country)) return { ok: false, problem: "invoice_country" };
  if (!country && (address || zip || city)) country = "NL";
  const recipient: InvoiceRecipient = {};
  const companyName = clean(r.companyName, 100);
  if (companyName) recipient.companyName = companyName;
  if (vat) recipient.ustId = vat;
  if (address) recipient.address1 = address;
  if (zip) recipient.zip = zip;
  if (city) recipient.city = city;
  if (country && (address || zip || city)) recipient.country = country;
  return { ok: true, email, recipient: Object.keys(recipient).length ? recipient : null };
}

export function newInvoiceState(email: string, recipient: InvoiceRecipient | null): InvoiceState {
  return { status: "pending", email, to: maskEmail(email), recipient, recipientPatched: false, autoAttempts: 0, manualRetries: 0, roundStartedAt: null, nextAttemptAt: null, claimAt: null, lastError: null, sentAt: null };
}

/** Is a pending invoice due for a try now? Pure. */
export function invoiceDue(inv: InvoiceState | null | undefined, now: Date): boolean {
  if (!inv || inv.status !== "pending") return false;
  return !inv.nextAttemptAt || inv.nextAttemptAt <= now.toISOString();
}

export type ResendOutcome = { kind: "sent" } | { kind: "not_ready" } | { kind: "error"; code: string };

/** The next state after one try. Pure: `patchFailed` = the PATCH was needed and failed (then no resend happened). */
export function afterAttempt(inv: InvoiceState, outcome: ResendOutcome | { kind: "patch_failed"; code: string }, now: Date): InvoiceState {
  const n = { ...inv, claimAt: null, autoAttempts: inv.autoAttempts + 1, roundStartedAt: inv.roundStartedAt ?? now.toISOString() };
  if (outcome.kind === "sent") return { ...n, status: "sent", email: null, recipient: null, nextAttemptAt: null, lastError: null, sentAt: now.toISOString() };
  if (outcome.kind === "patch_failed") return { ...n, status: "failed", nextAttemptAt: null, lastError: `recipient_${outcome.code}` };
  if (outcome.kind === "error") return { ...n, status: "failed", nextAttemptAt: null, lastError: outcome.code };
  // Not ready yet: wait, unless this round has lasted long enough.
  if (now.getTime() - Date.parse(n.roundStartedAt!) >= INVOICE_ROUND_MS) return { ...n, status: "failed", nextAttemptAt: null, lastError: "not_ready" };
  const wait = INVOICE_BACKOFF_S[Math.min(n.autoAttempts - 1, INVOICE_BACKOFF_S.length - 1)];
  return { ...n, nextAttemptAt: new Date(now.getTime() + wait * 1000).toISOString(), lastError: "not_ready" };
}

/** A new round after the host taps retry (failed) or "send" on the login notice (pending, nobody polling). */
export function retryRound(inv: InvoiceState): InvoiceState | null {
  if (inv.status === "sent") return null;
  if (inv.status === "failed") {
    if (inv.manualRetries >= INVOICE_MAX_MANUAL_RETRIES) return null;
    return { ...inv, status: "pending", manualRetries: inv.manualRetries + 1, autoAttempts: 0, roundStartedAt: null, nextAttemptAt: null, lastError: null };
  }
  // Pending that nobody polled (the host left the paid screen): a fresh round.
  return { ...inv, autoAttempts: 0, roundStartedAt: null, nextAttemptAt: null, claimAt: null };
}

/** What the tablet may see. */
export function publicInvoice(inv: InvoiceState | null | undefined) {
  if (!inv) return null;
  return { status: inv.status, to: inv.to, canRetry: inv.status === "failed" && inv.manualRetries < INVOICE_MAX_MANUAL_RETRIES, error: inv.lastError ? inv.lastError.split(":")[0].slice(0, 40) : null };
}
