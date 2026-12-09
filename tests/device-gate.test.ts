import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { codeFingerprint, DEVICE_COOKIE, DEVICE_HEADER, safeEqual, signDevice, verifyDevice } from "@/lib/device-gate";

const SECRET = "s".repeat(40);
const CODE1 = "AAAA-BBBB-CCCC-DDDD";
const CODE2 = "EEEE-FFFF-GGGG-HHHH";

function liveEnv() {
  vi.stubEnv("DATA_MODE", "live");
  vi.stubEnv("DEVICE_GATE", "");
  vi.stubEnv("DEVICE_GATE_SECRET", SECRET);
  vi.stubEnv("DEVICE_CODES", `Beurs 1:${CODE1},Beurs 2:${CODE2}`);
}

/** Every API route in the app, from the file tree, so a new route is covered automatically. */
function apiRoutes(dir = join(process.cwd(), "src/app/api"), base = "/api"): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...apiRoutes(p, `${base}/${name.replace(/^\[(.+)\]$/, "x-$1")}`));
    else if (name === "route.ts") out.push(base);
  }
  return out;
}

async function callProxy(path: string, init: { cookie?: string; headers?: Record<string, string>; method?: string } = {}) {
  const { proxy } = await import("@/proxy");
  const headers = new Headers(init.headers);
  if (init.cookie) headers.set("cookie", `${DEVICE_COOKIE}=${init.cookie}`);
  return proxy(new NextRequest(`https://beurs.example${path}`, { method: init.method ?? "GET", headers }));
}
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";
const forwarded = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

async function enrol(code: string, ip = "10.0.0.1") {
  const { POST } = await import("@/app/api/enrol/route");
  return POST(new Request("https://beurs.example/api/enrol", { method: "POST", headers: { "x-forwarded-for": ip }, body: JSON.stringify({ code }) }));
}
const cookieFrom = (res: Response) => /aftersales_device=([^;]+)/.exec(res.headers.get("set-cookie") ?? "")?.[1];

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllEnvs());

describe("device gate", () => {
  it("answers 401 on every API route without a cookie (live), except /api/enrol", async () => {
    liveEnv();
    const routes = apiRoutes();
    expect(routes.length).toBeGreaterThan(10);
    for (const r of routes) {
      const res = await callProxy(r);
      if (r === "/api/enrol") expect(passed(res)).toBe(true);
      else expect([r, res.status]).toEqual([r, 401]);
    }
  });

  it("is open in demo mode, closed (503) when live lacks codes or secret", async () => {
    vi.stubEnv("DATA_MODE", "demo");
    expect(passed(await callProxy("/api/config"))).toBe(true);
    liveEnv();
    vi.stubEnv("DEVICE_GATE_SECRET", "short");
    expect((await callProxy("/api/config")).status).toBe(503);
  });

  it("enrols with the right code, rejects a wrong one, and backs off after a failure", async () => {
    liveEnv();
    const bad = await enrol("WRONG-CODE-0000-0000", "10.0.0.9");
    expect(bad.status).toBe(401);
    expect(cookieFrom(bad)).toBeUndefined();
    expect((await enrol(CODE1, "10.0.0.9")).status).toBe(429); // even the right code waits
    const ok = await enrol(CODE1, "10.0.0.2");
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ ok: true, device: "Beurs 1" });
    const setCookie = ok.headers.get("set-cookie") ?? "";
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=strict/i);
    expect(setCookie).toMatch(/Secure/i);
    expect(setCookie).not.toContain(CODE1);
    const res = await callProxy("/api/config", { cookie: cookieFrom(ok) });
    expect(passed(res)).toBe(true);
    expect(decodeURIComponent(forwarded(res, DEVICE_HEADER) ?? "")).toBe("Beurs 1");
  });

  it("refuses forged, tampered, revoked and expired cookies", async () => {
    liveEnv();
    const good = await signDevice(SECRET, { d: "Beurs 1", f: await codeFingerprint(CODE1), r: null, iat: Date.now() });
    const [body, sig] = good.split(".");
    const forgedBody = Buffer.from(JSON.stringify({ d: "Beurs 2", f: await codeFingerprint(CODE2), r: null, iat: Date.now() })).toString("base64url");
    const otherSecret = await signDevice("x".repeat(40), { d: "Beurs 1", f: await codeFingerprint(CODE1), r: null, iat: Date.now() });
    const expired = await signDevice(SECRET, { d: "Beurs 1", f: await codeFingerprint(CODE1), r: null, iat: Date.now() - 401 * 24 * 3600 * 1000 });
    for (const c of [`${forgedBody}.${sig}`, `${body}.${sig.slice(0, -2)}xx`, otherSecret, expired, "garbage", `${body}.`]) {
      expect((await callProxy("/api/sales", { cookie: c, method: "POST" })).status).toBe(401);
    }
    expect(passed(await callProxy("/api/sales", { cookie: good, method: "POST" }))).toBe(true);
    // Rik changes Beurs 1's code: the old cookie (a replay) stops working.
    vi.stubEnv("DEVICE_CODES", `Beurs 1:NEW1-NEW1-NEW1-NEW1,Beurs 2:${CODE2}`);
    expect((await callProxy("/api/sales", { cookie: good, method: "POST" })).status).toBe(401);
    // Removing a device revokes it too.
    vi.stubEnv("DEVICE_CODES", `Beurs 2:${CODE2}`);
    expect(await verifyDevice(good, { secret: SECRET, devices: [{ name: "Beurs 2", code: CODE2 }] })).toBeNull();
  });

  it("drops device headers a caller sends itself", async () => {
    vi.stubEnv("DATA_MODE", "demo");
    const res = await callProxy("/api/sales", { headers: { [DEVICE_HEADER]: "Beurs 1" } });
    expect(passed(res)).toBe(true);
    expect(forwarded(res, DEVICE_HEADER)).toBeNull();
  });

  it("compares in constant time and still gets the answer right", () => {
    expect(safeEqual("abc", "abc")).toBe(true);
    expect(safeEqual("abc", "abd")).toBe(false);
    expect(safeEqual("abc", "abcd")).toBe(false);
  });
});

describe("tablet -> Solo binding", () => {
  it("binds this iPad's reader in its signed cookie and warns when the other iPad uses it", async () => {
    liveEnv();
    vi.doMock("@/lib/readers", () => ({ isPairedReader: async (id: string) => id.startsWith("rdr_") }));
    const { POST } = await import("@/app/api/device/reader/route");
    const bind = (device: string, readerId: string, force = false) =>
      POST(new Request("https://beurs.example/api/device/reader", { method: "POST", headers: { [DEVICE_HEADER]: device }, body: JSON.stringify({ readerId, force }) }));
    const first = await bind("Beurs 1", "rdr_AAAA1111");
    expect(first.status).toBe(200);
    const cookie = cookieFrom(first)!;
    const res = await callProxy("/api/sales", { cookie, method: "POST" });
    expect(forwarded(res, "x-aftersales-device-reader")).toBe("rdr_AAAA1111");
    const clash = await bind("Beurs 2", "rdr_AAAA1111");
    expect(clash.status).toBe(409);
    expect(await clash.json()).toEqual({ error: "reader_in_use", usedBy: "Beurs 1" });
    expect((await bind("Beurs 2", "rdr_AAAA1111", true)).status).toBe(200); // confirmed on purpose
    expect((await bind("Beurs 2", "nope")).status).toBe(400);
  });
});

describe("device names with spaces and ' | ' (Rik, 2026-12-09)", () => {
  const names = ["Aftersales Shop | Vault Architect", "Aftersales Shop | Alchemist", "Aftersales Shop | Brain Fog"];
  it("parse in DEVICE_CODES and DEVICE_READERS", async () => {
    const { parseDeviceCodes } = await import("@/lib/device-gate");
    const { fixedReaders } = await import("@/lib/device-binding");
    const codes = parseDeviceCodes(names.map((n, i) => ` ${n} : code-${i}-aaaaaaaaaaaaaaaa `).join(","));
    expect(codes.map((d) => d.name)).toEqual(names);
    expect(codes[2].code).toBe("code-2-aaaaaaaaaaaaaaaa");
    const readers = fixedReaders(names.map((n, i) => `${n}:rdr_${i}`).join(", "));
    expect(readers.get("Aftersales Shop | Alchemist")).toBe("rdr_1");
  });
  it("survive the proxy header round trip, also non-ASCII", async () => {
    const { encodeDeviceHeader, deviceFromHeaders } = await import("@/lib/device-gate");
    for (const n of [...names, "Café | Één"]) {
      const h = new Headers({ "x-aftersales-device": encodeDeviceHeader(n) });
      expect(deviceFromHeaders(h)).toBe(n);
    }
  });
  it("short label for the rail", async () => {
    const { shortDeviceName } = await import("@/lib/format");
    expect(names.map(shortDeviceName)).toEqual(["Vault Architect", "Alchemist", "Brain Fog"]);
    expect(shortDeviceName("Beurs 1")).toBe("Beurs 1");
  });
});
