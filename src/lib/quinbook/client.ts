import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { quinbookCredentials, serverEnv } from "@/lib/env";

// The only module that talks to Quinbook. Server-side only: the client secret and
// the bearer token never reach the browser.
//
// Conventions follow scripts/phase0/lib.mjs and rheijmen/Sherlocked-quinbook26:
// client_credentials grant on POST /v1/auth/token, Bearer token on every call.
//
// Safety: Quinbook is LIVE production. `quinbookGet` is the default. Writes go through
// `quinbookWrite`, which refuses unless ORDERS_ENABLED is on (feature flag, default off).

export class QuinbookError extends Error {
  constructor(
    message: string,
    public status: number,
    public requestId: string | null,
    public body: unknown,
    /** "auth": the token request failed (credentials refused); "api": a data call failed. */
    public stage: "auth" | "api" = "api",
  ) {
    super(message);
    this.name = "QuinbookError";
  }
}

type Token = { accessToken: string; expiresAt: number };
let tokenCache: Token | null = null;
let tokenInFlight: Promise<Token> | null = null;

async function fetchToken(): Promise<Token> {
  const { quinbookBaseUrl } = serverEnv();
  const { id, secret } = quinbookCredentials();
  const res = await fetch(`${quinbookBaseUrl}/v1/auth/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: id,
      client_secret: secret,
      device_type: "server",
      device_info: "sherlocked-aftersales host-app",
    }),
    cache: "no-store",
  });
  const requestId = res.headers.get("x-request-id");
  if (!res.ok) {
    // OAuth error bodies ({ error, error_description }) carry no secrets.
    const text = await res.text().catch(() => "");
    throw new QuinbookError(`Quinbook auth failed (HTTP ${res.status})`, res.status, requestId, text.slice(0, 300), "auth");
  }
  const json = (await res.json()) as { access_token: string; expires_in?: number };
  return { accessToken: json.access_token, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
}

async function token(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 60_000) return tokenCache.accessToken;
  tokenInFlight ??= fetchToken().finally(() => {
    tokenInFlight = null;
  });
  tokenCache = await tokenInFlight;
  return tokenCache.accessToken;
}

async function call<T>(method: string, path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  const { quinbookBaseUrl } = serverEnv();
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${quinbookBaseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${await token()}`,
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
        ...headers,
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    const requestId = res.headers.get("x-request-id");
    if (res.status === 401 && attempt === 0) {
      tokenCache = null; // token expired early: refresh once
      continue;
    }
    if (res.status === 429 && attempt === 0) {
      const wait = Math.min(Number(res.headers.get("retry-after") || 1), 5) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* keep raw text */
    }
    if (!res.ok) throw new QuinbookError(`Quinbook ${method} ${path} failed (HTTP ${res.status})`, res.status, requestId, parsed);
    return parsed as T;
  }
  throw new QuinbookError(`Quinbook ${method} ${path} failed after retry`, 0, null, null);
}

/** Read-only call. The only kind this stream (app skeleton) uses against live Quinbook. */
export function quinbookGet<T>(path: string): Promise<T> {
  return call<T>("GET", path);
}

/**
 * Write call (orders, payments). Refuses unless the ORDERS_ENABLED feature flag is on.
 * Do not turn the flag on without Rik's OK: every call creates live data.
 */
export function quinbookWrite<T>(method: "POST" | "PUT" | "PATCH" | "DELETE", path: string, body?: unknown, idempotencyKey?: string): Promise<T> {
  if (!serverEnv().ordersEnabled) {
    return Promise.reject(new QuinbookError(`Refused ${method} ${path}: ORDERS_ENABLED is off`, 0, null, null));
  }
  return call<T>(method, path, body, idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {});
}
