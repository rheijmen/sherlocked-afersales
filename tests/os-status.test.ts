import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ip-allowlist-os", () => ({ readOsIpWhitelist: async () => null }));

import { proxy } from "@/proxy";
import { isOsStatusRequest, OS_STATUS_PATH } from "@/lib/os-status-path";
import { checkOsSecret, osStatus, resetOsStatusCache, OS_STATUS_CACHE_MS } from "@/lib/os-status";
import type { ReaderStatusRead } from "@/lib/readers";

// OS reads the Solo status server to server (Rik, 2026-12-30).
const SECRET = "s3cret-for-tests-only-0123456789";

describe("proxy: only GET /api/readers/status skips the IP whitelist", () => {
  beforeEach(() => {
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("DEVICE_GATE_SECRET", "x".repeat(40));
    vi.stubEnv("DEVICE_CODES", "Balie:code-1234");
    vi.stubEnv("ALLOWED_IPS", "203.0.113.1");
  });
  afterEach(() => vi.unstubAllEnvs());
  const call = (method: string, path: string) =>
    proxy(new NextRequest(`https://shop.example${path}`, { method, headers: { "x-real-ip": "198.51.100.9", "sec-fetch-site": "same-origin", "content-type": "application/json" } }));
  const passed = (r: Response) => r.headers.get("x-middleware-next") === "1";

  it("lets GET /api/readers/status through from an address not on the list", async () => {
    expect(passed(await call("GET", "/api/readers/status"))).toBe(true);
  });
  it("keeps the gate for look-alikes, other methods and other routes", async () => {
    for (const [m, p] of [
      ["GET", "/api/readers/status/"],
      ["GET", "/api/readers/status/x"],
      ["GET", "/api/readers/statusx"],
      ["GET", "/api/readers/STATUS"],
      ["GET", "/api/readers"],
      ["GET", "/api/readers/demo-solo-1"],
      ["HEAD", "/api/readers/status"],
      ["POST", "/api/readers/status"],
      ["DELETE", "/api/readers/status"],
      ["GET", "/api/config"],
    ]) {
      const r = await call(m, p);
      expect(passed(r), `${m} ${p}`).toBe(false);
      expect(r.status, `${m} ${p}`).toBe(401);
    }
  });
  it("the exemption is the exact path and GET", () => {
    expect(OS_STATUS_PATH).toBe("/api/readers/status");
    expect(isOsStatusRequest("GET", "/api/readers/status")).toBe(true);
    expect(isOsStatusRequest("get", "/api/readers/status")).toBe(false);
    expect(isOsStatusRequest("GET", "/api/readers/status?x=1")).toBe(false);
  });
});

describe("x-os-secret", () => {
  it("not set = off; missing or wrong = denied; equal = ok", () => {
    expect(checkOsSecret(SECRET, {})).toBe("off");
    expect(checkOsSecret(SECRET, { OS_STATUS_SECRET: "  " })).toBe("off");
    expect(checkOsSecret(null, { OS_STATUS_SECRET: SECRET })).toBe("denied");
    expect(checkOsSecret("", { OS_STATUS_SECRET: SECRET })).toBe("denied");
    expect(checkOsSecret(SECRET + "x", { OS_STATUS_SECRET: SECRET })).toBe("denied");
    expect(checkOsSecret("short", { OS_STATUS_SECRET: SECRET })).toBe("denied");
    expect(checkOsSecret(SECRET, { OS_STATUS_SECRET: SECRET })).toBe("ok");
  });
});

describe("GET /api/readers/status body", () => {
  const now = Date.parse("2026-12-30T13:00:00Z");
  const env = { OS_STATUS_SECRET: SECRET };
  const readers = async () => [
    { id: "rdr_A", name: "Alchemist", status: "paired", model: "solo" },
    { id: "rdr_V", name: "Vault-Architect", status: "paired", model: "solo" },
    { id: "rdr_X", name: "Spare", status: "paired", model: "solo" },
  ];
  const reads: Record<string, ReaderStatusRead> = {
    rdr_A: { ok: true, live: { online: true, batteryLevel: 2, state: "IDLE", connectionType: null, lastActivity: "2026-12-30T08:26:29Z", firmwareVersion: "3.3.44.1" } },
    rdr_V: { ok: true, live: { online: true, batteryLevel: 12, state: "IDLE", connectionType: "Wi-Fi", lastActivity: "2026-12-30T12:55:00Z", firmwareVersion: "3.3.44.1" } },
    rdr_X: { ok: false, reason: "timeout" },
  };
  let calls = 0;
  const deps = () => ({ env, now: () => now, pairedReaders: readers, readReaderStatus: async (id: string) => (calls++, reads[id]) });
  beforeEach(() => {
    resetOsStatusCache();
    calls = 0;
  });

  it("404 when off, 401 without or with a wrong secret; no SumUp call then", async () => {
    expect((await osStatus(SECRET, { ...deps(), env: {} })).status).toBe(404);
    expect((await osStatus(null, deps())).status).toBe(401);
    expect((await osStatus("nope", deps())).status).toBe(401);
    expect(calls).toBe(0);
  });

  it("per Solo: light and reason from solo-light, raw values, read time; one failure stays its own", async () => {
    const r = await osStatus(SECRET, deps());
    expect(r.status).toBe(200);
    const list = r.body.readers as Record<string, unknown>[];
    expect(list.map((x) => [x.name, x.light, x.reason, x.error])).toEqual([
      ["Alchemist", "green", "connected", null], // old 2% reading: never an alarm
      ["Vault-Architect", "orange", "battery_low", null],
      ["Spare", "grey", "unknown", "timeout"],
    ]);
    expect(list[0]).toEqual({
      id: "rdr_A",
      name: "Alchemist",
      light: "green",
      reason: "connected",
      error: null,
      raw: { status: "ONLINE", batteryLevel: 2, lastActivity: "2026-12-30T08:26:29Z", connectionType: null, firmwareVersion: "3.3.44.1" },
      readAt: "2026-12-30T13:00:00.000Z",
    });
    expect(JSON.stringify(r.body)).not.toMatch(/merchant|passcode|menu_lock|secret/i);
  });

  it("caches 30 s: a second call within the window does not call SumUp", async () => {
    await osStatus(SECRET, deps());
    expect(calls).toBe(3);
    const again = await osStatus(SECRET, deps());
    expect(again.body.cached).toBe(true);
    expect(calls).toBe(3);
    const later = await osStatus(SECRET, { ...deps(), now: () => now + OS_STATUS_CACHE_MS + 1 });
    expect(later.body.cached).toBe(false);
    expect(calls).toBe(6);
  });

  it("the paired list failing is a 502 without details", async () => {
    const r = await osStatus(SECRET, { ...deps(), pairedReaders: async () => Promise.reject(Object.assign(new Error("x"), { kind: "unreachable" })) });
    expect(r).toEqual({ status: 502, body: { error: "sumup_unreachable" } });
  });
});
