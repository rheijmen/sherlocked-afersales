import "server-only";
import { quinbookGet, quinbookWrite } from "./client";

/**
 * Mails the booker the order confirmation. Quinbook skips an order with `silent: true` but still answers
 * success (live 2026-12-31, docs/streams/upsell.md P8). Rounds and Players check out silently, so such an
 * order is made not silent first. That change makes Quinbook send its own "Your Order - Update" mail as well.
 */
export async function sendConfirmation(iOrder: number): Promise<{ success?: boolean } | null> {
  const order = await quinbookGet<{ silent?: boolean | null }>(`/v2/order/${iOrder}`);
  if (order?.silent) await quinbookWrite("PATCH", `/v2/order/${iOrder}/flags`, { silent: false });
  return quinbookWrite("POST", `/v2/order/${iOrder}/resend-confirmation`);
}
