import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// The provider reads env and uses global fetch; both are stubbed here. No network, no money.
const ENV = {
  SUMUP_MERCHANT_CODE: "MTEST123",
  SUMUP_READER_ID: "rdr_ENVFALLBACK1",
  SUMUP_AFFILIATE_APP_ID: "nl.sherlocked.test",
  SUMUP_AFFILIATE_KEY: "AFF-KEY",
  SUMUP_MAX_AMOUNT_CENTS: "25000",
};
const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

type Route = (url: URL, init: RequestInit) => Response | undefined;
let routes: Route[] = [];
const calls: { method: string; path: string; body?: any }[] = [];

beforeEach(() => {
  vi.resetModules();
  for (const [k, v] of Object.entries(ENV)) vi.stubEnv(k, v);
  routes = [];
  calls.length = 0;
  vi.stubGlobal("fetch", async (u: string, init: RequestInit = {}) => {
    const url = new URL(u);
    calls.push({ method: init.method ?? "GET", path: url.pathname, body: init.body ? JSON.parse(String(init.body)) : undefined });
    for (const r of routes) {
      const res = r(url, init);
      if (res) return res;
    }
    return json(404, { errors: { detail: "Not Found" } });
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const load = async () => (await import("@/lib/payment/sumup")).sumupProvider;
const req = { saleId: "sale-1", attempt: 2, amountCents: 12750, currency: "EUR" as const, description: "Voucher 150", hostId: "h-x", location: "beurs", tips: false, readerId: "rdr_TABLETA0001" };

describe("sumup provider", () => {
  it("sends amount, per-attempt foreign id and host tags; no tip prompt", async () => {
    routes.push((u, i) => (i.method === "POST" && u.pathname.endsWith("/readers/rdr_TABLETA0001/checkout") ? json(201, { data: { checkout_id: "co-1", client_transaction_id: "ct-1" } }) : undefined));
    const p = await load();
    const r = await p.startCheckout(req);
    expect(r.checkoutId).toBe("rdr_TABLETA0001~ct-1~co-1");
    const b = calls[0].body;
    expect(b.total_amount).toEqual({ currency: "EUR", minor_unit: 2, value: 12750 });
    expect(b.affiliate.foreign_transaction_id).toBe("sale-1.2");
    expect(b.affiliate.tags).toMatchObject({ host_id: "h-x", sale_id: "sale-1", attempt: "2" });
    expect(b.tip_rates).toBeUndefined();
  });

  it("waits out READER_BUSY right after a failed attempt", async () => {
    let n = 0;
    routes.push((u, i) => {
      if (i.method !== "POST" || !u.pathname.endsWith("/checkout")) return undefined;
      return ++n < 2 ? json(422, { errors: { type: "READER_BUSY", detail: "There is a pending checkout for the device." } }) : json(201, { data: { checkout_id: "co-2", client_transaction_id: "ct-2" } });
    });
    const p = await load();
    vi.useFakeTimers();
    const pr = p.startCheckout(req);
    await vi.advanceTimersByTimeAsync(2_500);
    vi.useRealTimers();
    expect((await pr).checkoutId).toBe("rdr_TABLETA0001~ct-2~co-2");
    expect(n).toBe(2);
  });

  it("refuses below EUR 1.00 and above the cap without calling SumUp", async () => {
    const p = await load();
    await expect(p.startCheckout({ ...req, amountCents: 85 })).rejects.toThrow(/minimum/);
    await expect(p.startCheckout({ ...req, amountCents: 30000 })).rejects.toThrow(/cap/);
    expect(calls).toHaveLength(0);
  });

  it("maps verified transactions: SUCCESSFUL with code and tip, FAILED as declined, nothing yet as pending", async () => {
    const txs: Record<string, unknown> = {
      "ct-ok": { id: "tx-1", transaction_code: "TCODE", status: "SUCCESSFUL", amount: 137.5, tip_amount: 10, currency: "EUR" },
      "ct-no": { id: "tx-2", transaction_code: "TFAIL", status: "FAILED", amount: 127.5, currency: "EUR" },
    };
    routes.push((u) => (u.pathname.endsWith("/transactions") ? (txs[u.searchParams.get("client_transaction_id")!] ? json(200, txs[u.searchParams.get("client_transaction_id")!]) : json(404, {})) : undefined));
    routes.push((u) => (u.pathname.includes("/readers/rdr_TABLETB0002/checkout/") ? json(200, { data: { checkout_id: "co-p", status: "pending" } }) : undefined));
    const p = await load();
    expect(await p.getResult("rdr_TABLETA0001~ct-ok~co-1")).toEqual({ status: "successful", transactionCode: "TCODE", transactionId: "tx-1", amountCents: 13750, tipCents: 1000 });
    expect(await p.getResult("rdr_TABLETA0001~ct-no~co-2")).toEqual({ status: "failed", reason: "declined" });
    expect(await p.getResult("rdr_TABLETB0002~ct-wait~co-p")).toEqual({ status: "pending" });
  });

  it("FAILED with the reader checkout 'cancelled' is a cancel, never a decline (Rik, 2026-12-16)", async () => {
    routes.push((u) => (u.pathname.endsWith("/transactions") ? json(200, { id: "tx-3", transaction_code: "TX3", status: "FAILED", amount: 10, currency: "EUR" }) : undefined));
    routes.push((u) => (u.pathname.includes("/readers/rdr_TABLETA0001/checkout/co-x") ? json(200, { data: { checkout_id: "co-x", status: "cancelled" } }) : undefined));
    routes.push((u) => (u.pathname.includes("/readers/rdr_TABLETA0001/checkout/co-d") ? json(200, { data: { checkout_id: "co-d", status: "failed" } }) : undefined));
    const p = await load();
    expect(await p.getResult("rdr_TABLETA0001~ct-x~co-x")).toEqual({ status: "failed", reason: "cancelled" });
    expect(await p.getResult("rdr_TABLETA0001~ct-d~co-d")).toEqual({ status: "failed", reason: "declined" });
  });

  it("every FAILED is logged with what could tell an X on the Solo from a decline (no card digits)", async () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    routes.push((u) => (u.pathname.endsWith("/transactions") ? json(200, { id: "tx-9", transaction_code: "TX9", status: "FAILED", amount: 1, currency: "EUR", entry_mode: "contactless", card: { type: "VISA", last_4_digits: "4242" } }) : undefined));
    routes.push((u) => (u.pathname.includes("/checkout/co-9") ? json(200, { data: { checkout_id: "co-9", status: "failed", payment_status: "declined", payment_failure_reason: "Card declined by issuer" } }) : undefined));
    const p = await load();
    expect(await p.getResult("rdr_TABLETA0001~ct-9~co-9")).toEqual({ status: "failed", reason: "declined" });
    const call = info.mock.calls.find((c) => c[0] === "sumup FAILED")!;
    expect(call[1]).toEqual({ ctid: "ct-9", readerCheckout: "failed", paymentStatus: "declined", failureReason: "Card declined by issuer", entryMode: "contactless", cardSeen: true });
    expect(JSON.stringify(call)).not.toContain("4242");
    info.mockRestore();
  });

  it("cancel terminates the reader and ignores 422 (reader no longer waiting)", async () => {
    routes.push((u) => (u.pathname.endsWith("/terminate") ? json(422, { errors: { type: "READER_OFFLINE", detail: "The device is offline." } }) : undefined));
    const p = await load();
    await expect(p.cancel("rdr_TABLETB0002~ct-1~co-1")).resolves.toBeUndefined();
    expect(calls[0].path).toBe("/v0.1/merchants/MTEST123/readers/rdr_TABLETB0002/terminate");
  });

  it("uses the tablet's reader, not the env fallback, and rejects a malformed reader id", async () => {
    routes.push((u, i) => (i.method === "POST" && u.pathname.endsWith("/checkout") ? json(201, { data: { checkout_id: "co-b", client_transaction_id: "ct-b" } }) : undefined));
    const p = await load();
    const r = await p.startCheckout({ ...req, readerId: "rdr_TABLETB0002" });
    expect(calls[0].path).toBe("/v0.1/merchants/MTEST123/readers/rdr_TABLETB0002/checkout");
    expect(r.checkoutId).toBe("rdr_TABLETB0002~ct-b~co-b");
    await expect(p.startCheckout({ ...req, readerId: "rdr_x/../../me" })).rejects.toThrow(/invalid reader id/);
    expect(calls).toHaveLength(1);
  });

  it("without readerId falls back to SUMUP_READER_ID, and fails loudly when that is unset", async () => {
    routes.push((u, i) => (i.method === "POST" && u.pathname.endsWith("/checkout") ? json(201, { data: { checkout_id: "co-f", client_transaction_id: "ct-f" } }) : undefined));
    // readerId is required by the app's types; this covers the provider's single-reader fallback.
    const { readerId: _drop, ...rest } = req;
    const noReader = rest as unknown as typeof req;
    let p = await load();
    expect((await p.startCheckout(noReader)).checkoutId).toBe("rdr_ENVFALLBACK1~ct-f~co-f");
    vi.stubEnv("SUMUP_READER_ID", "");
    vi.resetModules();
    p = await load();
    await expect(p.startCheckout(noReader)).rejects.toThrow(/no reader chosen/);
    expect(calls).toHaveLength(1);
  });
});
