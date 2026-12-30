// Thin SumUp REST client for the Solo Cloud API, reader settings and the
// Transactions API. Only endpoints that exist in SumUp's openapi.json
// (fetched 2026-12-08) are used; each method names its operationId.
//
// Auth: `apiKey` is optional. In the Claude sandbox an egress proxy injects
// the Bearer key for api.sumup.com, so no key is passed. On Vercel, pass
// process.env.SUMUP_API_KEY. The key is never logged or put in errors.

import { normalizeSumUpKey } from "./api-key";
import type { MinorUnits, VerifiedTransaction } from "./types";

export const SUMUP_BASE_URL = "https://api.sumup.com";

export interface SumUpClientOptions {
  merchantCode: string;
  apiKey?: string;
  baseUrl?: string;
  userAgent?: string;
  /** Injected for tests. Defaults to globalThis.fetch. */
  fetch?: typeof fetch;
  /** Per-request timeout. Default 10 s. */
  timeoutMs?: number;
}

/** Error with SumUp's error `type` (e.g. READER_BUSY, READER_OFFLINE, INVALID_AFFILIATE_KEY). */
export class SumUpApiError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly type: string | undefined,
    readonly detail: string | undefined,
    readonly path: string,
  ) {
    super(`SumUp ${httpStatus}${type ? ` ${type}` : ""} on ${path}${detail ? `: ${detail}` : ""}`);
    this.name = "SumUpApiError";
  }
}

export interface Affiliate {
  app_id: string;
  key: string;
  foreign_transaction_id?: string;
  tags?: Record<string, string>;
}

export interface CreateReaderCheckoutBody {
  total_amount: { currency: "EUR"; minor_unit: 2; value: MinorUnits };
  description?: string;
  return_url?: string;
  affiliate?: Affiliate;
  tip_rates?: [number, number, number];
  tip_timeout?: number;
}

export interface ReaderCheckout {
  checkout_id: string;
  client_transaction_id: string;
  status: "pending" | "successful" | "failed" | "cancelled" | string;
  payment_status?: string | null;
  payment_failure_reason?: string | null;
  total_amount?: { currency: string; value: number };
  valid_until?: string;
  created_at?: string;
  updated_at?: string;
}

export interface ReaderStatus {
  status: "ONLINE" | "OFFLINE" | string;
  state?: "IDLE" | "SELECTING_TIP" | "WAITING_FOR_CARD" | "WAITING_FOR_PIN" | "WAITING_FOR_SIGNATURE" | "UPDATING_FIRMWARE" | string;
  battery_level?: number;
  connection_type?: string;
  firmware_version?: string;
  last_activity?: string;
}

export interface Reader {
  id: string;
  name: string;
  status: string;
  device?: { identifier?: string; model?: string };
  created_at?: string;
  updated_at?: string;
}

export class SumUpClient {
  private readonly base: string;
  private readonly f: typeof fetch;
  private readonly timeoutMs: number;
  private readonly ua: string;

  constructor(private readonly opts: SumUpClientOptions) {
    if (!opts.merchantCode) throw new Error("SumUpClient: merchantCode is required");
    this.base = opts.baseUrl ?? SUMUP_BASE_URL;
    this.f = opts.fetch ?? globalThis.fetch.bind(globalThis);
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    // The Sales API returns 412 without a User-Agent; send one everywhere.
    this.ua = opts.userAgent ?? "sherlocked-aftersales/1.0";
  }

  get merchantCode(): string {
    return this.opts.merchantCode;
  }

  private m(path: string): string {
    return `/v0.1/merchants/${encodeURIComponent(this.opts.merchantCode)}${path}`;
  }

  private async request<T>(
    method: string,
    path: string,
    { body, query, allow404 = false }: { body?: unknown; query?: Record<string, string>; allow404?: boolean } = {},
  ): Promise<T | null> {
    const url = new URL(path, this.base);
    for (const [k, v] of Object.entries(query ?? {})) url.searchParams.set(k, v);
    const headers: Record<string, string> = { Accept: "application/json", "User-Agent": this.ua };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const key = normalizeSumUpKey(this.opts.apiKey).key; // tolerate "Bearer ..." or quotes
    if (key) headers.Authorization = `Bearer ${key}`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await this.f(url.toString(), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: ctrl.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    const text = await res.text();
    let json: any = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.status === 404 && allow404) return null;
    if (!res.ok) {
      // Two error shapes exist: {errors:{type,detail}} and RFC 9457 problem+json {type,title,detail}.
      const e = json?.errors;
      const type: string | undefined =
        (typeof e?.type === "string" ? e.type : undefined) ??
        (typeof json?.type === "string" ? problemType(json.type) : undefined);
      const detail: string | undefined =
        (typeof e?.detail === "string" ? e.detail : undefined) ??
        (typeof json?.detail === "string" ? json.detail : undefined) ??
        (e && typeof e === "object" ? JSON.stringify(e).slice(0, 300) : undefined);
      throw new SumUpApiError(res.status, type, detail, url.pathname);
    }
    return json as T;
  }

  // ---------- Cloud API: checkouts ----------

  /** CreateReaderCheckout. 201 means accepted, not paid. */
  async createReaderCheckout(
    readerId: string,
    body: CreateReaderCheckoutBody,
  ): Promise<{ checkoutId: string; clientTransactionId: string }> {
    const r = await this.request<{ data: { checkout_id?: string; id?: string; client_transaction_id: string } }>(
      "POST",
      this.m(`/readers/${encodeURIComponent(readerId)}/checkout`),
      { body },
    );
    const d = r?.data;
    if (!d?.client_transaction_id) throw new SumUpApiError(201, "UNEXPECTED_RESPONSE", "no client_transaction_id", "checkout");
    return { checkoutId: d.checkout_id ?? d.id ?? "", clientTransactionId: d.client_transaction_id };
  }

  /** GetReaderCheckout: status pending | successful | failed | cancelled. */
  async getReaderCheckout(readerId: string, checkoutId: string): Promise<ReaderCheckout | null> {
    const r = await this.request<{ data: ReaderCheckout }>(
      "GET",
      this.m(`/readers/${encodeURIComponent(readerId)}/checkout/${encodeURIComponent(checkoutId)}`),
      { allow404: true },
    );
    return r?.data ?? null;
  }

  /**
   * CreateReaderTerminate. 202 = dispatched, no confirmation. Works only while the
   * reader waits for cardholder action. A terminated checkout is reported as failed.
   */
  async terminateReaderCheckout(readerId: string): Promise<void> {
    await this.request("POST", this.m(`/readers/${encodeURIComponent(readerId)}/terminate`), { body: {} });
  }

  /** GetReaderStatus: ONLINE/OFFLINE plus the screen state. */
  async getReaderStatus(readerId: string): Promise<ReaderStatus> {
    const r = await this.request<{ data: ReaderStatus }>("GET", this.m(`/readers/${encodeURIComponent(readerId)}/status`));
    return r!.data;
  }

  // ---------- Transactions API (verification source of truth) ----------

  /**
   * GetTransactionV2.1 by client_transaction_id (or foreign_transaction_id).
   * Returns null while SumUp has no transaction for it yet (404).
   */
  async getTransaction(
    by: { clientTransactionId: string } | { foreignTransactionId: string } | { id: string },
  ): Promise<VerifiedTransaction | null> {
    const query: Record<string, string> =
      "clientTransactionId" in by
        ? { client_transaction_id: by.clientTransactionId }
        : "foreignTransactionId" in by
          ? { foreign_transaction_id: by.foreignTransactionId }
          : { id: by.id };
    const t = await this.request<any>("GET", `/v2.1/merchants/${encodeURIComponent(this.opts.merchantCode)}/transactions`, {
      query,
      allow404: true,
    });
    if (!t || !t.id) return null;
    return {
      id: String(t.id),
      transactionCode: String(t.transaction_code ?? ""),
      status: String(t.status ?? ""),
      // Transactions API returns major units as a JSON number (e.g. 12.5).
      amountMinor: Math.round(Number(t.amount) * 100),
      tipMinor: Math.round(Number(t.tip_amount ?? 0) * 100),
      currency: String(t.currency ?? ""),
      foreignTransactionId: t.foreign_transaction_id ?? undefined,
      clientTransactionId: t.client_transaction_id ?? undefined,
      entryMode: typeof t.entry_mode === "string" ? t.entry_mode : undefined,
      cardSeen: !!(t.card && (t.card.type || t.card.last_4_digits)),
    };
  }

  // ---------- Readers: pairing and settings ----------

  /** ListReaders. */
  async listReaders(): Promise<Reader[]> {
    const r = await this.request<{ items: Reader[] }>("GET", this.m(`/readers`));
    return r?.items ?? [];
  }

  /** CreateReader: pairs a logged-out Solo using the code on its screen (8-9 chars, valid 5 min). */
  async createReader(pairingCode: string, name: string): Promise<Reader> {
    const r = await this.request<Reader>("POST", this.m(`/readers`), { body: { pairing_code: pairingCode, name } });
    return r!;
  }

  /** DeleteReader. The Solo must also be disconnected on the device: Connections > API > Disconnect. */
  async deleteReader(readerId: string): Promise<void> {
    await this.request("DELETE", this.m(`/readers/${encodeURIComponent(readerId)}`));
  }

  /**
   * GetReaderSettings. The response contains the menu-lock passcode in clear text;
   * this method drops it and returns only whether the lock is enabled.
   */
  async getMenuLockEnabled(readerId: string): Promise<boolean | undefined> {
    const r = await this.request<{ data: { menu_lock?: { enabled?: boolean; passcode?: string } } }>(
      "GET",
      this.m(`/readers/${encodeURIComponent(readerId)}/settings`),
    );
    return r?.data?.menu_lock?.enabled;
  }

  /**
   * UpdateReaderSettings (menu lock). Solo firmware 3.3.44.0+, reader online.
   * When enabling on a reader without a passcode, the passcode must be sent too.
   */
  async updateMenuLock(readerId: string, menuLock: { enabled?: boolean; passcode?: string }): Promise<void> {
    if (menuLock.enabled === undefined && menuLock.passcode === undefined) {
      throw new Error("updateMenuLock: pass enabled and/or passcode");
    }
    await this.request("PATCH", this.m(`/readers/${encodeURIComponent(readerId)}/settings`), {
      body: { menu_lock: menuLock },
    });
  }
}

/** "https://developer.sumup.com/problem/reader-offline" -> "READER_OFFLINE". */
function problemType(uri: string): string {
  const last = uri.split("/").pop() ?? uri;
  return last.replace(/-/g, "_").toUpperCase();
}
