import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACCESS_HEADER, codeFingerprint, DEVICE_COOKIE, DEVICE_HEADER, signDevice } from "@/lib/device-gate";
import { canonicalIp, clearAllowlistCache, clientIp, ipsFromSetting, isIpAllowed, loadAllowlist, OS_WHITELIST_SQL, osWhitelistEnabled, parseIpList } from "@/lib/ip-allowlist";

const SECRET = "s".repeat(40);
const CODE = "AAAABBBBCCCCDDDD";
const BEURS = "203.0.113.10";
const ELSEWHERE = "198.51.100.7";

async function callProxy(path: string, init: { ip?: string; cookie?: string; headers?: Record<string, string> } = {}) {
  const { proxy } = await import("@/proxy");
  const headers = new Headers(init.headers);
  if (init.ip) headers.set("x-vercel-forwarded-for", init.ip);
  if (init.cookie) headers.set("cookie", `${DEVICE_COOKIE}=${init.cookie}`);
  return proxy(new NextRequest(`https://shop.example${path}`, { headers }));
}
const passed = (res: Response) => res.headers.get("x-middleware-next") === "1";
const forwarded = (res: Response, name: string) => res.headers.get(`x-middleware-request-${name}`);

beforeEach(() => {
  clearAllowlistCache();
  vi.stubEnv("DEVICE_GATE", "");
  vi.stubEnv("DEVICE_GATE_SECRET", SECRET);
  vi.stubEnv("DEVICE_CODES", `Admin:${CODE}`);
  vi.stubEnv("ALLOWED_IPS", "");
  vi.stubEnv("OS_SALES_LOG_ENABLED", "");
});
afterEach(() => vi.unstubAllEnvs());

describe("ip list parsing", () => {
  it("canonical form, like the cockpit", () => {
    expect(canonicalIp(" ::FFFF:203.0.113.10 ")).toBe("203.0.113.10");
    expect(canonicalIp("2001:DB8::1")).toBe("2001:db8::1");
  });
  it("keeps single addresses only: no ranges, wildcards or names", () => {
    expect(parseIpList("203.0.113.10, 203.0.113.11 ,, 10.0.0.0/8, *, beurs.example, 999.1.1.1, 2001:db8::1")).toEqual(["203.0.113.10", "203.0.113.11", "2001:db8::1"]);
  });
  it("reads the OS setting shape [{ ip, label }] and ignores junk", () => {
    expect(ipsFromSetting([{ ip: "203.0.113.10", label: "Beurs 1" }, { ip: "nope" }, null, "x", { label: "no ip" }])).toEqual(["203.0.113.10"]);
    expect(ipsFromSetting({ ip: "203.0.113.10" })).toEqual([]);
    expect(ipsFromSetting(undefined)).toEqual([]);
  });
  it("an empty or unknown address is never allowed", () => {
    expect(isIpAllowed(null, [BEURS])).toBe(false);
    expect(isIpAllowed("", [BEURS])).toBe(false);
    expect(isIpAllowed(BEURS, [])).toBe(false);
    expect(isIpAllowed(`::ffff:${BEURS}`, [BEURS])).toBe(true);
  });
  it("client address: the platform header wins over a visitor-supplied x-forwarded-for", () => {
    expect(clientIp(new Headers({ "x-vercel-forwarded-for": ELSEWHERE, "x-forwarded-for": BEURS }))).toBe(ELSEWHERE);
    expect(clientIp(new Headers({ "x-forwarded-for": `${BEURS}, 10.0.0.1` }))).toBe(BEURS);
    expect(clientIp(new Headers({ "x-forwarded-for": "not-an-ip" }))).toBeNull();
    expect(clientIp(new Headers())).toBeNull();
  });
});

describe("loadAllowlist", () => {
  it("OS list first, env as fallback, none when both are empty", async () => {
    expect(await loadAllowlist(async () => [{ ip: BEURS, label: "" }], { ALLOWED_IPS: ELSEWHERE }, 1)).toEqual({ ips: [BEURS], source: "os" });
    clearAllowlistCache();
    expect(await loadAllowlist(async () => null, { ALLOWED_IPS: ELSEWHERE }, 1)).toEqual({ ips: [ELSEWHERE], source: "env" });
    clearAllowlistCache();
    expect(await loadAllowlist(async () => [], {}, 1)).toEqual({ ips: [], source: "none" });
  });
  it("caches for 30 s, then reads again", async () => {
    const read = vi.fn(async () => [{ ip: BEURS }]);
    await loadAllowlist(read, {}, 0);
    await loadAllowlist(read, {}, 29_000);
    expect(read).toHaveBeenCalledTimes(1);
    await loadAllowlist(read, {}, 31_000);
    expect(read).toHaveBeenCalledTimes(2);
  });
  it("OS down: keeps the last good OS list; without one, the env fallback; never throws", async () => {
    await loadAllowlist(async () => [{ ip: BEURS }], {}, 0);
    const down = async () => {
      throw new Error("connection refused");
    };
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await loadAllowlist(down, { ALLOWED_IPS: ELSEWHERE }, 40_000)).toEqual({ ips: [BEURS], source: "os" });
    clearAllowlistCache();
    expect(await loadAllowlist(down, { ALLOWED_IPS: ELSEWHERE }, 80_000)).toEqual({ ips: [ELSEWHERE], source: "env" });
    clearAllowlistCache();
    expect(await loadAllowlist(down, {}, 120_000)).toEqual({ ips: [], source: "none" });
    err.mockRestore();
  });
});

describe("proxy with an IP whitelist", () => {
  it("a whitelisted address passes without a code, marked as ip access, with no device identity", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    const res = await callProxy("/api/config", { ip: BEURS });
    expect(passed(res)).toBe(true);
    expect(forwarded(res, ACCESS_HEADER)).toBe("ip");
    expect(forwarded(res, DEVICE_HEADER)).toBeNull();
  });
  it("any other address gets 401 with the reason and its own address only (no list, no admin route)", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const res = await callProxy("/api/config", { ip: ELSEWHERE });
    expect(res.status).toBe(401);
    const body = await res.json();
    // Rik 2026-12-20: the caller's own address is back, for the blocked screen. Nothing of the list.
    expect(body).toEqual({ error: "device_not_enrolled", reason: "ip_not_allowed", ip: ELSEWHERE });
    expect(JSON.stringify(body)).not.toContain(BEURS);
    // Also in the server log, for an admin to add in OS.
    expect(info).toHaveBeenCalledWith("gate refused", { ip: ELSEWHERE, path: "/api/config" });
    info.mockRestore();
  });
  it("no address at all is refused, and the body then carries no ip field", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    const res = await callProxy("/api/config");
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "device_not_enrolled", reason: "ip_not_allowed" });
  });
  it("a visitor cannot claim a whitelisted address or ip access through their own headers", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    const res = await callProxy("/api/config", { ip: ELSEWHERE, headers: { "x-forwarded-for": BEURS, [ACCESS_HEADER]: "ip", [DEVICE_HEADER]: "Admin" } });
    expect(res.status).toBe(401);
    const ok = await callProxy("/api/config", { ip: BEURS, headers: { [ACCESS_HEADER]: "device", [DEVICE_HEADER]: "Admin" } });
    expect(forwarded(ok, ACCESS_HEADER)).toBe("ip");
    expect(forwarded(ok, DEVICE_HEADER)).toBeNull();
  });
  it("the admin route: a valid device cookie passes from anywhere and keeps its identity", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    const cookie = await signDevice(SECRET, { d: "Admin", f: await codeFingerprint(CODE), r: null, iat: Date.now() });
    for (const ip of [ELSEWHERE, BEURS]) {
      const res = await callProxy("/api/config", { ip, cookie });
      expect(passed(res)).toBe(true);
      expect(forwarded(res, ACCESS_HEADER)).toBe("device");
      expect(forwarded(res, DEVICE_HEADER)).toBe("Admin");
    }
  });
  it("a forged cookie from outside is still refused", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    expect((await callProxy("/api/config", { ip: ELSEWHERE, cookie: "abc.def" })).status).toBe(401);
  });
  it("whitelist without codes: the Beurs works, outside is told there is no admin route", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    vi.stubEnv("DEVICE_CODES", "");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(passed(await callProxy("/api/config", { ip: BEURS }))).toBe(true);
    const res = await callProxy("/api/config", { ip: ELSEWHERE });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "device_not_enrolled", reason: "ip_not_allowed", ip: ELSEWHERE });
    err.mockRestore();
  });
  it("no whitelist: exactly the old behaviour (code only; misconfigured stays closed with 503)", async () => {
    const res = await callProxy("/api/config", { ip: BEURS });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "device_not_enrolled", reason: "no_code" });
    vi.stubEnv("DEVICE_CODES", "");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await callProxy("/api/config", { ip: BEURS })).status).toBe(503);
    err.mockRestore();
  });
  it("no codes and the whitelist empty or unreadable (cold start): 503, never a code route, on every route", async () => {
    vi.stubEnv("DEVICE_CODES", "");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    for (const path of ["/api/config", "/api/catalogue", "/api/guests"]) {
      const res = await callProxy(path, { ip: ELSEWHERE });
      expect(res.status).toBe(503);
      expect(await res.json()).toEqual({ error: "device_gate_misconfigured", reason: "list_unavailable", ip: ELSEWHERE });
    }
    err.mockRestore();
  });
  it("whitelist without codes: the catalogue route gives the same refusal as config", async () => {
    vi.stubEnv("ALLOWED_IPS", BEURS);
    vi.stubEnv("DEVICE_CODES", "");
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    const a = await (await callProxy("/api/config", { ip: ELSEWHERE })).json();
    const b = await (await callProxy("/api/catalogue", { ip: ELSEWHERE })).json();
    expect(b).toEqual(a);
    expect(b).toEqual({ error: "device_not_enrolled", reason: "ip_not_allowed", ip: ELSEWHERE });
    err.mockRestore();
  });
  it("the gate switched off stays open (local development)", async () => {
    vi.stubEnv("DEVICE_GATE", "off");
    expect(passed(await callProxy("/api/config", { ip: ELSEWHERE }))).toBe(true);
  });
});

describe("routes for a tablet that got in by IP", () => {
  it("GET /api/device: not server-bound, access ip", async () => {
    const { GET } = await import("@/app/api/device/route");
    const res = await GET(new Request("https://shop.example/api/device", { headers: { [ACCESS_HEADER]: "ip" } }));
    expect(await res.json()).toMatchObject({ gate: false, access: "ip", device: null });
  });
  it("POST /api/device/reader: accepts a paired Solo and leaves the choice on the tablet", async () => {
    const { POST } = await import("@/app/api/device/reader/route");
    const res = await POST(new Request("https://shop.example/api/device/reader", { method: "POST", headers: { [ACCESS_HEADER]: "ip" }, body: JSON.stringify({ readerId: "demo-solo-1" }) }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, device: null });
    expect(res.headers.get("set-cookie")).toBeNull();
    const bad = await POST(new Request("https://shop.example/api/device/reader", { method: "POST", headers: { [ACCESS_HEADER]: "ip" }, body: JSON.stringify({ readerId: "rdr_FAKE" }) }));
    expect(bad.status).toBe(400);
  });
});

describe("OS whitelist read (Beurs Settings table)", () => {
  it("has its own switch and needs DATABASE_URL", () => {
    expect(osWhitelistEnabled({ OS_IP_WHITELIST_ENABLED: "true", DATABASE_URL: "postgres://x" })).toBe(true);
    expect(osWhitelistEnabled({ OS_IP_WHITELIST_ENABLED: "true" })).toBe(false);
    expect(osWhitelistEnabled({ OS_SALES_LOG_ENABLED: "true", DATABASE_URL: "postgres://x" })).toBe(false);
    expect(osWhitelistEnabled({ OS_IP_WHITELIST_ENABLED: "off", DATABASE_URL: "postgres://x" })).toBe(false);
  });
  it("reads only active rows assigned to the app", () => {
    expect(OS_WHITELIST_SQL).toMatch(/where w\.active and a\.app = \$1/);
    expect(OS_WHITELIST_SQL).toMatch(/join beurs_ip_whitelist_apps a on a\.entry_id = w\.id/);
  });
});
