import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
// Wires the module from environment variables (Vercel project settings).
// Only names are listed here; values live in Vercel / .env.local, never in git.
//
//   SUMUP_API_KEY             secret. Optional where a proxy injects it.
//   SUMUP_MERCHANT_CODE       e.g. the M... code of Sherlocked International B.V.
//   SUMUP_AFFILIATE_APP_ID    e.g. nl.sherlocked.aftersales
//   SUMUP_AFFILIATE_KEY       secret
//   SUMUP_WEBHOOK_URL         https://<preview-or-prod-host>/api/sumup/webhook (optional: polling only without it)
//   SUMUP_WEBHOOK_SECRET      secret, >= 32 random chars (signs our return_url token)
//   SUMUP_MAX_AMOUNT_MINOR    cap per checkout in cents. Default 100 (EUR 1.00) until Rik approves real sales.
//   SUMUP_MAX_ATTEMPTS        default 3

import { SumUpClient } from "./client";
import { PaymentService, type PaymentServiceConfig } from "./payment-service";
import { sumUpApiKey } from "@/lib/sumup/api-key";
import type { PaymentStore } from "./store";

export function createSumUpFromEnv(
  store: PaymentStore,
  env: Record<string, string | undefined> = (globalThis as any).process?.env ?? {},
  extra: Partial<PaymentServiceConfig> = {},
): { client: SumUpClient; payments: PaymentService } {
  const need = (k: string) => {
    const v = env[k];
    if (!v) throw new Error(`missing env ${k}`);
    return v;
  };
  const client = new SumUpClient({ merchantCode: need("SUMUP_MERCHANT_CODE"), apiKey: sumUpApiKey(env) });
  const webhook =
    env.SUMUP_WEBHOOK_URL && env.SUMUP_WEBHOOK_SECRET
      ? { baseUrl: env.SUMUP_WEBHOOK_URL, secret: env.SUMUP_WEBHOOK_SECRET }
      : undefined;
  const payments = new PaymentService({
    client,
    store,
    affiliate: { appId: need("SUMUP_AFFILIATE_APP_ID"), key: need("SUMUP_AFFILIATE_KEY") },
    webhook,
    maxAmountMinor: Number(env.SUMUP_MAX_AMOUNT_MINOR ?? 100),
    maxAttempts: Number(env.SUMUP_MAX_ATTEMPTS ?? 3),
    ...extra,
  });
  return { client, payments };
}
