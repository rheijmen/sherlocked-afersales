import { maskEmail } from "@/lib/format";
import type { Sale } from "@/lib/order/types";

/** What the tablet may see of a sale: never the full guest email. */
export function publicSale(s: Sale) {
  return {
    id: s.id,
    status: s.status,
    attempt: s.attempt,
    totalCents: s.totalCents,
    recipient: s.recipientEmail ? maskEmail(s.recipientEmail) : null,
    vouchers: s.vouchers,
    orderNumber: s.order?.orderNumber ?? null,
    lastError: s.lastError,
  };
}
