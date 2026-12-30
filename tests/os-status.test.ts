import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/ip-allowlist-os", () => ({ readOsIpWhitelist: async () => null }));

import { proxy } from "@/proxy";
import { isOsStatusRequest, OS_STATUS_PATH } from "@/lib/os-status-path";
import { checkOsSecret, osStatus, resetOsStatusCache, OS_LIST_TIMEOUT_MS, OS_STATUS_CACHE_MS, OS_STATUS_TIMEOUT_MS } from "@/lib/os-status";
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

describe("GET /api/readers/status body (OS PR 103 shape)", () => {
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
  let timeouts: (number | undefined)[] = [];
  const deps = (t = now) => ({
    env,
    now: () => t,
    pairedReaders: async (o: { timeoutMs?: number }) => (timeouts.push(o.timeoutMs), readers()),
    readReaderStatus: async (id: string, o: { timeoutMs?: number }) => (calls++, timeouts.push(o.timeoutMs), reads[id]),
  });
  beforeEach(() => {
    resetOsStatusCache();
    calls = 0;
    timeouts = [];
  });

  it("404 when off, 401 without or with a wrong secret; no SumUp call then", async () => {
    expect((await osStatus(SECRET, { ...deps(), env: {} })).status).toBe(404);
    expect((await osStatus(null, deps())).status).toBe(401);
    expect((await osStatus("nope", deps())).status).toBe(401);
    expect(calls).toBe(0);
  });

  it("emits exactly OS's fields: asked_at, readers[id, name, battery_level, connection_type, last_activity, asked_at, light]", async () => {
    const r = await osStatus(SECRET, deps());
    expect(r.status).toBe(200);
    const body = r.body as { asked_at: string; readers: Record<string, unknown>[] };
    expect(body.asked_at).toBe("2026-12-30T13:00:00.000Z");
    const OS_FIELDS = ["id", "name", "battery_level", "connection_type", "last_activity", "asked_at", "light"];
    for (const x of body.readers) {
      for (const f of OS_FIELDS) expect(x, f).toHaveProperty(f);
      expect(["green", "orange", "red", "unknown"]).toContain(x.light);
      expect(x.battery_level === null || (typeof x.battery_level === "number" && x.battery_level >= 0 && x.battery_level <= 100)).toBe(true);
      expect(x).not.toHaveProperty("raw");
      for (const v of Object.values(x)) expect(v === null || typeof v !== "object").toBe(true); // flat
    }
    expect(body.readers[0]).toEqual({
      id: "rdr_A",
      name: "Alchemist",
      battery_level: 2,
      connection_type: null,
      last_activity: "2026-12-30T08:26:29Z",
      asked_at: "2026-12-30T13:00:00.000Z",
      light: "green", // an old 2% reading never alarms
      status: "ONLINE",
      reason: "connected",
      error: null,
      firmware_version: "3.3.44.1",
    });
    expect(body.readers.map((x) => [x.name, x.light, x.error])).toEqual([
      ["Alchemist", "green", null],
      ["Vault-Architect", "orange", null],
      ["Spare", "unknown", "timeout"], // one failure stays its own, never hides the others
    ]);
    expect(JSON.stringify(r.body)).not.toMatch(/merchant|passcode|menu_lock|secret/i);
  });

  it("timeouts fit OS's 8 s: list 2.5 s, then the Solos in parallel at 3 s each", async () => {
    await osStatus(SECRET, deps());
    expect(timeouts).toEqual([OS_LIST_TIMEOUT_MS, OS_STATUS_TIMEOUT_MS, OS_STATUS_TIMEOUT_MS, OS_STATUS_TIMEOUT_MS]);
    expect(OS_LIST_TIMEOUT_MS + OS_STATUS_TIMEOUT_MS).toBeLessThanOrEqual(6000);
  });

  it("caches 30 s; a cached answer keeps the asked_at of its round", async () => {
    await osStatus(SECRET, deps());
    expect(calls).toBe(3);
    const again = await osStatus(SECRET, deps(now + 20_000));
    expect(again.body.cached).toBe(true);
    expect(again.body.asked_at).toBe("2026-12-30T13:00:00.000Z");
    expect((again.body.readers as { asked_at: string }[])[0].asked_at).toBe("2026-12-30T13:00:00.000Z");
    expect(calls).toBe(3);
    const later = await osStatus(SECRET, deps(now + OS_STATUS_CACHE_MS + 1));
    expect(later.body.cached).toBe(false);
    expect(calls).toBe(6);
  });

  it("never a 200 with an empty list: no paired Solo or an unreadable list is a 502", async () => {
    expect(await osStatus(SECRET, { ...deps(), pairedReaders: async () => [] })).toEqual({ status: 502, body: { error: "no_paired_readers" } });
    const r = await osStatus(SECRET, { ...deps(), pairedReaders: async () => Promise.reject(Object.assign(new Error("x"), { kind: "unreachable" })) });
    expect(r).toEqual({ status: 502, body: { error: "sumup_unreachable" } });
  });
});
