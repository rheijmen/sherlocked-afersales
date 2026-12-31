import { maskEmail } from "@/lib/format";
import type { Sale } from "@/lib/order/types";
import { publicInvoice } from "@/lib/order/invoice";

/** What the tablet may see of a sale: never the full guest email. */
export function publicSale(s: Sale) {
  return {
    id: s.id,
    status: s.status,
    attempt: s.attempt,
    totalCents: s.totalCents,
    tipCents: s.tipCents ?? 0,
    recipient: s.recipientEmail ? maskEmail(s.recipientEmail) : null,
    vouchers: s.vouchers,
    orderNumber: s.order?.orderNumber ?? null,
    lastError: publicError(s.lastError),
    provider: s.providerStatus ?? null,
    invoice: publicInvoice(s.invoice),
    /** "Nog een ronde": is the guest's confirmation mail out? */
    roundMail: s.round?.mail ?? null,
  };
}

/**
 * Only a short error code reaches the tablet (security review 2026-12-15): "declined", "cancelled",
 * "amount_mismatch", ... Quinbook or SumUp error text stays in the server log and the OS row.
 */
export function publicError(e: string | null): string | null {
  if (!e) return null;
  const code = e.split(":")[0].trim();
  return /^[a-z][a-z_]{0,39}$/.test(code) ? code : "error";
}
