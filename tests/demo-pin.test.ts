// DEMO PIN (branch demo/pickup only): the pin must win over real Preview values.
import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));

const REAL = {
  DATA_MODE: "live",
  ORDERS_ENABLED: "1",
  TEST_PAYMENT_ENABLED: "1",
  OS_SALES_LOG_ENABLED: "1",
  OS_IP_WHITELIST_ENABLED: "1",
  PICKUP_NOTE_ENABLED: "1",
  DEVICE_GATE: "on",
  DATABASE_URL: "postgres://user:pass@db.example:5432/os",
  QUINBOOK_CLIENT_ID: "real-id",
  QUINBOOK_CLIENT_SECRET: "real-secret",
  SUMUP_API_KEY: "sup_sk_real",
  SUMUP_MERCHANT_CODE: "MREAL",
  L1NDA_API_KEY: "real-l1nda",
  PICKUP_SINCE: "2027-01-10",
};

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("demo pin", () => {
  it("wins over real values in every endpoint Rik will use", async () => {
    for (const [k, v] of Object.entries(REAL)) vi.stubEnv(k, v);
    vi.stubEnv("DEMO_PIN_TEST", "1");
    vi.resetModules();
    await import("@/lib/demo-pin");
    for (const k of ["DATABASE_URL", "QUINBOOK_CLIENT_ID", "QUINBOOK_CLIENT_SECRET", "SUMUP_API_KEY", "SUMUP_MERCHANT_CODE", "L1NDA_API_KEY"]) expect([k, process.env[k]]).toEqual([k, undefined]);

    const cfg = await (await (await import("@/app/api/config/route")).GET(new Request("https://x/api/config"))).json();
    expect(cfg).toMatchObject({ dataMode: "demo", ordersEnabled: false, pickup: true, pickupPay: true, testPayment: false });

    const health = await (await (await import("@/app/api/os-health/route")).GET()).json();
    expect(health.error).toBe("DATABASE_URL is not set");

    const pickup = await (await (await import("@/app/api/pickup/route")).GET(new Request("https://x/api/pickup"))).json();
    expect(pickup.orders).toHaveLength(4);

    const guests = await (await (await import("@/app/api/guests/route")).GET(new Request("https://x/api/guests"))).json();
    expect(guests.guests.every((g: { ref: string }) => g.ref.startsWith("demo-"))).toBe(true);

    const { proxy } = await import("@/proxy");
    const { NextRequest } = await import("next/server");
    const res = await proxy(new NextRequest("https://x/api/config"));
    expect(res.headers.get("x-middleware-next")).toBe("1"); // gate off: open, no OS whitelist read
  });
});
