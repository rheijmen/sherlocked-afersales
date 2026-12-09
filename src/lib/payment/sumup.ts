import "server-only";
import { PaymentNotImplementedError, type CheckoutRequest, type CheckoutStarted, type PaymentProvider, type PaymentResult } from "./types";

// STUB. The sumup stream fills this in (branch stream/sumup), based on the proven calls in
// scripts/phase0/e2e-voucher-spike.mjs and scripts/phase0/sumup-lib.mjs:
//   startCheckout: POST /v0.1/merchants/{code}/readers/{req.readerId}/checkout  (the tablet's own reader;
//                  getResult/cancel need the reader too, so encode it in the returned checkoutId)
//     { total_amount: {currency, minor_unit: 2, value}, description,
//       affiliate: {app_id, key, foreign_transaction_id: saleId, tags: {host, location, attempt}},
//       tip_rates (only when req.tips), return_url (webhook on Vercel) }
//   getResult:     GET /v2.1/merchants/{code}/transactions?client_transaction_id=...
//                  SUCCESSFUL -> successful, FAILED -> failed/declined, CANCELLED -> cancelled
//   cancel:        POST /v0.1/merchants/{code}/readers/{reader_id}/terminate
// Env (server only): SUMUP_MERCHANT_CODE, SUMUP_AFFILIATE_APP_ID, SUMUP_AFFILIATE_KEY, SUMUP_API_KEY
// (in cloud sessions the API key is injected by the proxy; on Vercel it is an env var).

export const sumupProvider: PaymentProvider = {
  name: "sumup",
  async startCheckout(_req: CheckoutRequest): Promise<CheckoutStarted> {
    throw new PaymentNotImplementedError("startCheckout");
  },
  async getResult(_checkoutId: string): Promise<PaymentResult> {
    throw new PaymentNotImplementedError("getResult");
  },
  async cancel(_checkoutId: string): Promise<void> {
    throw new PaymentNotImplementedError("cancel");
  },
};
