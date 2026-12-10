import { afterEach, describe, expect, it, vi } from "vitest";
import { describeKeyRefusal, normalizeSumUpKey, sumUpApiKey } from "@/lib/sumup/api-key";

const KEY = "sup_sk_TESTONLYnotarealkey123";

describe("SUMUP_API_KEY normalisation", () => {
  it.each([
    [KEY, KEY, []],
    [`  ${KEY}\n`, KEY, []],
    [`Bearer ${KEY}`, KEY, ["bearer_stripped"]],
    [`bearer   ${KEY}`, KEY, ["bearer_stripped"]],
    [`"${KEY}"`, KEY, ["quotes_stripped"]],
    [`'Bearer ${KEY}'`, KEY, ["quotes_stripped", "bearer_stripped"]],
    [`Bearer "${KEY}"`, KEY, ["bearer_stripped", "quotes_stripped"]],
    ["", "", ["missing"]],
    [undefined, "", ["missing"]],
    ["Bearer ", "", ["bearer_stripped", "missing"]],
    ["sup_pk_publicTESTONLY", "sup_pk_publicTESTONLY", ["public_key"]],
    ["abc123", "abc123", ["unexpected_prefix"]],
  ])("%j", (raw, key, notes) => {
    expect(normalizeSumUpKey(raw as string | undefined)).toEqual({ key, notes });
  });

  it("only strips one Bearer and leaves the key otherwise untouched", () => {
    expect(normalizeSumUpKey(`Bearer Bearer ${KEY}`).key).toBe(`Bearer ${KEY}`);
  });

  it("sumUpApiKey returns undefined when empty (proxy may inject)", () => {
    expect(sumUpApiKey({ SUMUP_API_KEY: " " })).toBeUndefined();
    expect(sumUpApiKey({ SUMUP_API_KEY: `Bearer ${KEY}` })).toBe(KEY);
  });
});

describe("401 log line tells the cases apart without leaking the key", () => {
  const cases: [string | undefined, RegExp][] = [
    [undefined, /is missing/],
    [`Bearer ${KEY}`, /had a "Bearer " prefix \(stripped/],
    ["sup_pk_publicTESTONLY", /is a public key \(sup_pk_\.\.\.\); server calls need a secret key \(sup_sk_\.\.\.\)/],
    ["abc123def", /does not start with the secret-key prefix sup_sk_/],
    [KEY, /HTTP 401\); key format looks right/],
  ];
  it.each(cases)("%j", (raw, re) => {
    const line = describeKeyRefusal(401, { SUMUP_API_KEY: raw });
    expect(line).toMatch(re);
    expect(line).toMatch(/HTTP 401/);
    if (raw) {
      const k = normalizeSumUpKey(raw).key;
      expect(line).not.toContain(k);
      if (k.length > 12) expect(line).not.toContain(k.slice(7)); // not even the part after the prefix
      expect(line).not.toMatch(new RegExp(`\\b${k.length}\\b`)); // no length either
    }
  });
});

describe("clients send the normalised key", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("SumUpClient strips a pasted Bearer prefix", async () => {
    const { SumUpClient } = await import("@/lib/sumup/client");
    const seen: string[] = [];
    const f = (async (_url: string, init: RequestInit) => {
      seen.push(String((init.headers as Record<string, string>).Authorization));
      return new Response(JSON.stringify({ items: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }) as unknown as typeof fetch;
    const c = new SumUpClient({ merchantCode: "MTEST", apiKey: `Bearer ${KEY}`, fetch: f } as never);
    await c.listReaders().catch(() => {});
    expect(seen[0]).toBe(`Bearer ${KEY}`);
  });
  it("readers send the normalised key and log a safe reason on 401", async () => {
    vi.stubEnv("SUMUP_API_KEY", `"Bearer ${KEY}"`);
    vi.stubEnv("SUMUP_MERCHANT_CODE", "MTEST");
    const seen: string[] = [];
    vi.stubGlobal("fetch", async (_u: string, init: RequestInit) => {
      seen.push(String((init.headers as Record<string, string>).Authorization));
      return new Response("{}", { status: 401 });
    });
    vi.resetModules();
    const { pairedReaders } = await import("@/lib/readers");
    const err = await pairedReaders().catch((e: Error) => e);
    expect(seen[0]).toBe(`Bearer ${KEY}`);
    expect(String((err as Error).message)).toMatch(/HTTP 401\): /);
    expect(String((err as Error).message)).toMatch(/"Bearer " prefix/);
    expect(String((err as Error).message)).toMatch(/surrounding quotes/);
    expect(String((err as Error).message)).not.toContain(KEY);
    vi.unstubAllGlobals();
  });
});
