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
  // Writes look like the app's own fetches (same-origin JSON) unless a test overrides the headers.
  const headers = new Headers((init.method ?? "GET") === "GET" ? {} : { "sec-fetch-site": "same-origin", "content-type": "application/json" });
  for (const [k, v] of Object.entries(init.headers ?? {})) headers.set(k, v);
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
  it("answers 401 on every API route without a cookie (live), except /api/enrol, GET /api/readers/status (OS, own secret) and GET /api/cron/rounds (Vercel, own secret)", async () => {
    liveEnv();
    const routes = apiRoutes();
    expect(routes.length).toBeGreaterThan(10);
    expect(routes).toContain("/api/readers/status");
    for (const r of routes) {
      const res = await callProxy(r);
      if (r === "/api/enrol" || r === "/api/readers/status" || r === "/api/cron/rounds") expect(passed(res)).toBe(true);
      else expect([r, res.status]).toEqual([r, 401]);
    }
    // Past the proxy, the schedule route refuses by itself: without the secret, and when none is configured.
    const { GET } = await import("@/app/api/cron/rounds/route");
    for (const secret of ["test-cron-secret-123", ""]) {
      vi.stubEnv("CRON_SECRET", secret);
      expect((await GET(new Request("https://beurs.example/api/cron/rounds"))).status).toBe(401);
      expect((await GET(new Request("https://beurs.example/api/cron/rounds", { headers: { authorization: "Bearer wrong" } }))).status).toBe(401);
    }
  });

  it("is on by default, also in demo mode; only DEVICE_GATE=off opens it; 503 without codes or secret", async () => {
    liveEnv();
    vi.stubEnv("DATA_MODE", "demo");
    for (const r of ["/api/readers", "/api/sales", "/api/config"]) expect([r, (await callProxy(r)).status]).toEqual([r, 401]);
    vi.stubEnv("DATA_MODE", "");
    expect((await callProxy("/api/readers")).status).toBe(401);
    vi.stubEnv("DEVICE_GATE", "OFF");
    expect(passed(await callProxy("/api/readers"))).toBe(true);
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("DEVICE_CODES", "");
    vi.stubEnv("DATA_MODE", "demo");
    expect((await callProxy("/api/readers")).status).toBe(503); // demo without codes: closed, not open
    liveEnv();
    vi.stubEnv("DEVICE_GATE_SECRET", "short");
    expect((await callProxy("/api/config")).status).toBe(503);
  });

  it("enrols with the right code, rejects a wrong one, and backs off after a failure", async () => {
    liveEnv();
    const bad = await enrol("WRONG-CODE-0000-0000", "10.0.0.9");
    expect(bad.status).toBe(401);
    expect(cookieFrom(bad)).toBeUndefined();
    expect((await enrol("WRONG-CODE-0000-0001", "10.0.0.9")).status).toBe(429); // a wrong code waits
    expect((await enrol(CODE1, "10.0.0.9")).status).toBe(200); // a right code passes during backoff (shared Beurs IP)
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
    // A valid device cookie does not let another site write (CSRF, review 2026-12-15).
    expect((await callProxy("/api/sales", { cookie: good, method: "POST", headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect((await callProxy("/api/sales", { cookie: good, method: "POST", headers: { "content-type": "text/plain" } })).status).toBe(403);
    // Rik changes Beurs 1's code: the old cookie (a replay) stops working.
    vi.stubEnv("DEVICE_CODES", `Beurs 1:NEW1-NEW1-NEW1-NEW1,Beurs 2:${CODE2}`);
    expect((await callProxy("/api/sales", { cookie: good, method: "POST" })).status).toBe(401);
    // Removing a device revokes it too.
    vi.stubEnv("DEVICE_CODES", `Beurs 2:${CODE2}`);
    expect(await verifyDevice(good, { secret: SECRET, devices: [{ name: "Beurs 2", code: CODE2 }] })).toBeNull();
  });

  it("drops device headers a caller sends itself", async () => {
    vi.stubEnv("DEVICE_GATE", "off");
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

describe("gate review fixes (tablets stream, 2026-12-09)", () => {
  it("G2: code compare is case-insensitive", async () => {
    liveEnv();
    vi.stubEnv("DEVICE_CODES", "Aftersales Shop | Alchemist:testcode-ipad1-0000001");
    const res = await enrol("TESTCODE-IPAD1-0000001", "10.1.0.1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, device: "Aftersales Shop | Alchemist" });
  });

  it("G3: backoff key prefers x-vercel-forwarded-for", async () => {
    const { clientKey } = await import("@/lib/enrol-backoff");
    const req = (h: Record<string, string>) => new Request("https://x/api/enrol", { headers: h });
    expect(clientKey(req({ "x-vercel-forwarded-for": "1.1.1.1", "x-forwarded-for": "9.9.9.9" }))).toBe("1.1.1.1");
    expect(clientKey(req({ "x-forwarded-for": "2.2.2.2, 3.3.3.3" }))).toBe("2.2.2.2");
    expect(clientKey(req({}))).toBe("unknown");
    liveEnv();
    const { POST } = await import("@/app/api/enrol/route");
    const send = (spoof: string) =>
      POST(new Request("https://x/api/enrol", { method: "POST", headers: { "x-vercel-forwarded-for": "5.5.5.5", "x-forwarded-for": spoof }, body: JSON.stringify({ code: "WRONG-CODE-0000-0000" }) }));
    expect((await send("6.6.6.1")).status).toBe(401);
    expect((await send("6.6.6.2")).status).toBe(429); // rotating x-forwarded-for does not escape
  });

  it("G5: failures map is pruned and capped", async () => {
    const { recordFailure, failureCount } = await import("@/lib/enrol-backoff");
    const t0 = 1_000_000;
    for (let i = 0; i < 1500; i++) recordFailure(`k${i}`, t0);
    expect(failureCount()).toBeLessThanOrEqual(1000);
    recordFailure("late", t0 + 60 * 60 * 1000); // an hour later: all old entries expired
    expect(failureCount()).toBe(1);
  });

  it("G6: code must be a string", async () => {
    liveEnv();
    const { POST } = await import("@/app/api/enrol/route");
    const res = await POST(new Request("https://x/api/enrol", { method: "POST", headers: { "x-forwarded-for": "10.2.0.1" }, body: JSON.stringify({ code: [CODE1] }) }));
    expect(res.status).toBe(401);
    expect(res.headers.get("set-cookie")).toBeNull();
  });
});

describe("start-up check of device names and codes", () => {
  const base = { DEVICE_GATE_SECRET: "s".repeat(40) };
  const A = "AAAA-BBBB-CCCC-DDDD";
  const B = "EEEE-FFFF-GGGG-HHHH";
  it("accepts the real tablet names", async () => {
    const { deviceConfigProblems } = await import("@/lib/device-gate");
    expect(
      deviceConfigProblems({
        ...base,
        DEVICE_CODES: `Aftersales Shop | Vault Architect:${A}, Aftersales Shop | Alchemist:${B}`,
        DEVICE_READERS: "Aftersales Shop | Vault Architect:rdr_1",
      }),
    ).toEqual([]);
  });
  it("rejects ',' and ':' in names, short or reused codes, unknown reader devices, without printing codes", async () => {
    const { deviceConfigProblems, gateConfig } = await import("@/lib/device-gate");
    const cases: [Record<string, string>, RegExp][] = [
      [{ DEVICE_CODES: `Shop, Alchemist:${A}` }, /entry 1 has no ":" \(a device name may not contain ","\)/],
      [{ DEVICE_CODES: `Shop: Alchemist:${A}` }, /second ":" \(a device name may not contain ":"\)/],
      [{ DEVICE_CODES: `X:short` }, /shorter than 16/],
      [{ DEVICE_CODES: `X:${A},Y:${A.toLowerCase()}` }, /reuses another device's code/],
      [{ DEVICE_CODES: `X:${A},X:${B}` }, /appears twice/],
      [{ DEVICE_CODES: `X:${A},` }, /empty/],
      [{ DEVICE_CODES: `X:${A}`, DEVICE_READERS: "Y:rdr_1" }, /not a device in DEVICE_CODES/],
      [{ DEVICE_CODES: `X:${A}`, DEVICE_READERS: "X, Y:rdr_1" }, /DEVICE_READERS entry 1 has no ":"/],
    ];
    for (const [env, re] of cases) {
      const problems = deviceConfigProblems({ ...base, ...env });
      expect(problems.join(" | ")).toMatch(re);
      expect(problems.join(" ")).not.toContain(A);
      expect(gateConfig({ ...base, ...env }).misconfigured).toBe(true);
    }
  });
  it("closes the gate with 503 on a bad name", async () => {
    liveEnv();
    vi.stubEnv("DEVICE_CODES", `Shop, Alchemist:${A}`);
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await callProxy("/api/config")).status).toBe(503);
    expect((await enrol(A, "10.3.0.1")).status).toBe(503);
    expect(err.mock.calls.join(" ")).toContain("may not contain");
    expect(err.mock.calls.join(" ")).not.toContain(A);
    err.mockRestore();
  });
});

describe("DEVICE_GATE=off on tablets (Rik, 2026-12-10: no enrolment codes)", () => {
  it("every API route passes with no codes or secret set, and enrol reports gate off", async () => {
    vi.stubEnv("DEVICE_GATE", "off");
    vi.stubEnv("DEVICE_CODES", "");
    vi.stubEnv("DEVICE_GATE_SECRET", "");
    vi.stubEnv("DATA_MODE", "live");
    for (const r of apiRoutes()) expect([r, passed(await callProxy(r))]).toEqual([r, true]);
    const res = await enrol("anything");
    expect(await res.json()).toEqual({ ok: true, device: null, gate: "off" });
  });
});
