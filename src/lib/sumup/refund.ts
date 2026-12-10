import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { sumUpApiKey } from "./api-key";

// Full refund of one SumUp transaction (SumUp REST API, "Refund a transaction", checked 2026-12-10
// via Context7 / developer.sumup.com/api/transactions/refund):
//   POST /v1.0/merchants/{merchant_code}/payments/{transaction_id}/refunds
//   no body = full refund; 201 on success; 400 / 403 / 404 / 409 (not refundable in its current
//   state) as problem+json. Scope payments or refunds.write.
// The older POST /v0.1/me/refund/{txn_id} (204) does the same; we use the merchant-scoped one.

export type RefundResult = { ok: true } | { ok: false; status: number; detail: string };

export async function refundTransaction(transactionId: string, f: typeof fetch = fetch, env: Record<string, string | undefined> = process.env): Promise<RefundResult> {
  const merchant = (env.SUMUP_MERCHANT_CODE ?? "").trim();
  if (!merchant) return { ok: false, status: 0, detail: "SUMUP_MERCHANT_CODE missing" };
  if (!/^[A-Za-z0-9-]{8,64}$/.test(transactionId)) return { ok: false, status: 0, detail: "invalid transaction id" };
  const key = sumUpApiKey(env);
  const res = await f(`https://api.sumup.com/v1.0/merchants/${encodeURIComponent(merchant)}/payments/${encodeURIComponent(transactionId)}/refunds`, {
    method: "POST",
    headers: { Accept: "application/json", ...(key ? { Authorization: `Bearer ${key}` } : {}) },
    cache: "no-store",
  }).catch((e: unknown) => ({ ok: false, status: 0, json: async () => ({ detail: e instanceof Error ? e.message : "network" }) }) as unknown as Response);
  if (res.ok) return { ok: true };
  const body = (await res.json().catch(() => ({}))) as { detail?: string; title?: string };
  return { ok: false, status: res.status, detail: String(body.detail ?? body.title ?? "").slice(0, 200) };
}
