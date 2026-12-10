// Webhook handling for the Cloud API event `solo.transaction.updated`.
//
// SumUp documents NO signature for this webhook (searched the developer docs
// and openapi.json on 2026-12-08: no signature header, no secret). What the
// docs do say: "After receiving a webhook call, your application must always
// verify if the event really took place, by calling a relevant SumUp's API."
// So security here is three layers:
//   1. return_url carries our own HMAC token per attempt (unguessable URL),
//      checked in constant time before anything else.
//   2. Strict shape check + merchant_code must be ours.
//   3. The body is only a hint: the result is re-read from the Transactions
//      API (PaymentService.handleWebhook) before any state change.
// Reply 2xx fast; SumUp retries non-2xx up to 5 times with backoff.

export interface SoloWebhookEvent {
  id: string;
  event_type: "solo.transaction.updated";
  timestamp: string;
  payload: {
    client_transaction_id: string;
    merchant_code: string;
    status: "successful" | "failed";
    failure_reason?: string;
  };
}

export class WebhookError extends Error {
  constructor(message: string, readonly code: "BAD_TOKEN" | "BAD_BODY" | "WRONG_MERCHANT" | "UNKNOWN_EVENT") {
    super(message);
    this.name = "WebhookError";
  }
}

export function parseSoloWebhook(rawBody: string, expectedMerchantCode: string): SoloWebhookEvent {
  let j: any;
  try {
    j = JSON.parse(rawBody);
  } catch {
    throw new WebhookError("body is not JSON", "BAD_BODY");
  }
  if (j?.event_type !== "solo.transaction.updated") {
    throw new WebhookError(`unexpected event_type ${String(j?.event_type)}`, "UNKNOWN_EVENT");
  }
  const p = j.payload;
  if (!p || typeof p.client_transaction_id !== "string" || !p.client_transaction_id) {
    throw new WebhookError("payload.client_transaction_id missing", "BAD_BODY");
  }
  if (p.status !== "successful" && p.status !== "failed") {
    throw new WebhookError(`payload.status ${String(p.status)}`, "BAD_BODY");
  }
  if (p.merchant_code !== expectedMerchantCode) {
    throw new WebhookError("merchant_code does not match", "WRONG_MERCHANT");
  }
  return {
    id: String(j.id ?? ""),
    event_type: "solo.transaction.updated",
    timestamp: String(j.timestamp ?? ""),
    payload: {
      client_transaction_id: p.client_transaction_id,
      merchant_code: p.merchant_code,
      status: p.status,
      failure_reason: typeof p.failure_reason === "string" ? p.failure_reason : undefined,
    },
  };
}

// ---------- return_url token (our own HMAC, Web Crypto so it runs on Node and Edge) ----------

const enc = new TextEncoder();

async function hmacHex(secret: string, message: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(message)));
  return Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
}

function timingSafeEqualStr(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Builds the return_url for one attempt: <base>?s=<sessionId>&a=<n>&t=<hmac>. */
export async function buildReturnUrl(baseUrl: string, secret: string, sessionId: string, attempt: number): Promise<string> {
  if (!baseUrl.startsWith("https://")) throw new Error("return_url must be HTTPS and publicly reachable");
  if (!secret || secret.length < 32) throw new Error("webhook secret must be at least 32 characters");
  const u = new URL(baseUrl);
  u.searchParams.set("s", sessionId);
  u.searchParams.set("a", String(attempt));
  u.searchParams.set("t", await hmacHex(secret, `${sessionId}.${attempt}`));
  return u.toString();
}

/** Checks the token on an incoming webhook URL. Returns the session id and attempt it was issued for. */
export async function verifyReturnUrlToken(
  requestUrl: string,
  secret: string,
): Promise<{ sessionId: string; attempt: number }> {
  const u = new URL(requestUrl);
  const s = u.searchParams.get("s") ?? "";
  const a = Number(u.searchParams.get("a"));
  const t = u.searchParams.get("t") ?? "";
  if (!s || !Number.isInteger(a) || a < 1 || !t) throw new WebhookError("token missing", "BAD_TOKEN");
  const expected = await hmacHex(secret, `${s}.${a}`);
  if (!timingSafeEqualStr(t, expected)) throw new WebhookError("token mismatch", "BAD_TOKEN");
  return { sessionId: s, attempt: a };
}
