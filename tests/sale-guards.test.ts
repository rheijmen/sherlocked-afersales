import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const start = vi.fn();
vi.mock("@/lib/order/runtime", () => ({ saleService: { start } }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  start.mockReset();
});

const post = async (extra: object = {}) => {
  const { POST } = await import("@/app/api/sales/route");
  return POST(new Request("https://x/api/sales", { method: "POST", body: JSON.stringify({ clientSaleId: "c1", hostId: "test", location: "beurs", lines: [], ...extra }) }));
};

describe("G-A: no sale without a durable log", () => {
  it("orders off: simulation path untouched (orders_disabled)", async () => {
    vi.stubEnv("ORDERS_ENABLED", "");
    const res = await post();
    expect([res.status, (await res.json()).error]).toEqual([503, "orders_disabled"]);
    expect(start).not.toHaveBeenCalled();
  });
  it.each([
    ["flag off", { OS_SALES_LOG_ENABLED: "", DATABASE_URL: "postgres://x" }],
    ["no DATABASE_URL", { OS_SALES_LOG_ENABLED: "1", DATABASE_URL: "" }],
  ])("orders on, %s: 503 durable_log_required before any reader call", async (_n, env) => {
    vi.stubEnv("ORDERS_ENABLED", "1");
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const res = await post();
    expect([res.status, (await res.json()).error]).toEqual([503, "durable_log_required"]);
    expect(start).not.toHaveBeenCalled();
    expect(err.mock.calls.join(" ")).not.toContain("postgres://");
    err.mockRestore();
  });
  it("orders on and log on: the sale starts", async () => {
    vi.stubEnv("ORDERS_ENABLED", "1");
    vi.stubEnv("OS_SALES_LOG_ENABLED", "1");
    vi.stubEnv("DATABASE_URL", "postgres://x");
    vi.stubEnv("DEVICE_GATE", "off");
    start.mockResolvedValue({ ok: false, error: "quote_failed", problems: [] });
    expect((await post()).status).toBe(422);
    expect(start).toHaveBeenCalledOnce();
  });
  it("an unknown location is refused before the sale service (review 2026-12-15)", async () => {
    vi.stubEnv("ORDERS_ENABLED", "1");
    vi.stubEnv("OS_SALES_LOG_ENABLED", "1");
    vi.stubEnv("DATABASE_URL", "postgres://x");
    vi.stubEnv("DEVICE_GATE", "off");
    start.mockClear();
    for (const location of ["elsewhere", "<script>", undefined, 1]) {
      const res = await post({ location });
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "bad_location" });
    }
    expect(start).not.toHaveBeenCalled();
  });
});

describe("G-B: needs_repair log line", () => {
  it("has ids, host, device, SumUp code; no guest email", async () => {
    const { reportRepair } = await import("@/lib/order/service");
    const lines: string[] = [];
    reportRepair(
      {
        id: "s1",
        hostId: "l1nda-7",
        deviceName: "Aftersales Shop | Alchemist",
        location: "beurs",
        totalCents: 100,
        payment: { transactionCode: "TX123", transactionId: "t", tipCents: 0 },
        recipientEmail: "guest@example.com",
        lastError: "Quinbook 403 ADD-BOOKINGS for guest@example.com",
      } as never,
      (m) => lines.push(m),
    );
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^NEEDS_REPAIR /);
    const j = JSON.parse(lines[0].slice("NEEDS_REPAIR ".length));
    expect(j).toMatchObject({ saleId: "s1", hostId: "l1nda-7", device: "Aftersales Shop | Alchemist", sumup: "TX123", totalCents: 100 });
    expect(lines[0]).not.toContain("guest@example.com");
    expect(j.error).toContain("<email>");
  });
});
