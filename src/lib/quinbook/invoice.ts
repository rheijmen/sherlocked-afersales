import "server-only";
import { QuinbookError, quinbookWrite } from "./client";
import { quinbookErrorCode } from "./players";
import type { InvoiceRecipient, ResendOutcome } from "@/lib/order/invoice";

// "Factuur mailen naar..." (src/lib/order/invoice.ts). Proven live by the quinbook stream on order
// 11942902 (2026-12-16, docs/streams/quinbook.md "Invoice"):
//   PATCH /v2/order/{iOrder}/recipient  {companyName, ustId, address1, zip, city, country, updateCustomerRecord:false}
//         -> 200, same iOrder, same iCustomer, no successor; the invoice is re-created asynchronously
//   POST  /v2/order/{iOrder}/resend-invoice {recipient:"external", emailAddress}
//         -> 409 ERR_9999 "Invoice document is not yet available" right after the PATCH, 200 {success:true} ~15 s later
// Error texts may hold the address: only codes leave this module.

export type InvoiceSender = {
  patchRecipient(iOrder: number, recipient: InvoiceRecipient, key: string): Promise<{ ok: true } | { ok: false; code: string }>;
  resend(iOrder: number, email: string, key: string): Promise<ResendOutcome>;
};

const codeOf = (e: unknown) => quinbookErrorCode(e) ?? (e instanceof QuinbookError ? (e.status === 0 ? "disabled" : `http_${e.status}`) : "error");

/**
 * 409 ERR_9999 on resend-invoice: proven live as "Invoice document is not yet available". The body's
 * exact shape is not pinned down, so any 409 ERR_9999 here counts as "still waiting" (bounded: the
 * round fails after ~65 s and the host can retry). Pure.
 */
export function isNotReady(e: unknown): boolean {
  return e instanceof QuinbookError && e.status === 409 && quinbookErrorCode(e) === "ERR_9999";
}

export const quinbookInvoiceSender: InvoiceSender = {
  async patchRecipient(iOrder, recipient, key) {
    try {
      await quinbookWrite("PATCH", `/v2/order/${iOrder}/recipient`, { ...recipient, updateCustomerRecord: false }, key);
      return { ok: true };
    } catch (e) {
      return { ok: false, code: codeOf(e) };
    }
  },
  async resend(iOrder, email, key) {
    try {
      await quinbookWrite("POST", `/v2/order/${iOrder}/resend-invoice`, { recipient: "external", emailAddress: email }, key);
      return { kind: "sent" };
    } catch (e) {
      if (isNotReady(e)) return { kind: "not_ready" };
      return { kind: "error", code: codeOf(e) };
    }
  },
};
