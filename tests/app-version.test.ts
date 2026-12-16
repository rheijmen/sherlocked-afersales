import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { parseResume, RESUME_MAX_AGE_MS, shouldReload } from "@/lib/app-version";

// Self-update (Rik, 2026-12-16): an iPad on an old bundle after a deploy refreshes itself.
describe("when to reload", () => {
  it("only for a different, known live build, and once per live build", () => {
    expect(shouldReload("aaaaaaa", "bbbbbbb", null)).toBe(true);
    expect(shouldReload("aaaaaaa", "aaaaaaa", null)).toBe(false);
    expect(shouldReload("aaaaaaa", "bbbbbbb", "bbbbbbb")).toBe(false); // already tried: no loop
    expect(shouldReload("aaaaaaa", "ccccccc", "bbbbbbb")).toBe(true); // a newer deploy since
  });
  it("never for local builds or when the server did not answer", () => {
    expect(shouldReload("dev", "bbbbbbb", null)).toBe(false);
    expect(shouldReload("aaaaaaa", "dev", null)).toBe(false);
    expect(shouldReload("aaaaaaa", null, null)).toBe(false);
  });
});

describe("resume note across the reload", () => {
  const now = 1_800_000_000_000;
  it("host and cart come back when fresh", () => {
    expect(parseResume(JSON.stringify({ hostId: "l1nda-7", cart: [{ key: "item:1" }], at: now - 5000 }), now)).toEqual({ hostId: "l1nda-7", cart: [{ key: "item:1" }], at: now - 5000 });
    expect(parseResume(JSON.stringify({ hostId: "l1nda-7", at: now }), now)).toEqual({ hostId: "l1nda-7", cart: undefined, at: now });
  });
  it("stale, broken or empty notes are ignored", () => {
    expect(parseResume(JSON.stringify({ hostId: "h", at: now - RESUME_MAX_AGE_MS - 1 }), now)).toBeNull();
    expect(parseResume("{not json", now)).toBeNull();
    expect(parseResume(JSON.stringify({ at: now }), now)).toBeNull();
    expect(parseResume(null, now)).toBeNull();
  });
});

describe("wiring", () => {
  const sw = readFileSync("src/components/ServiceWorker.tsx", "utf8");
  const route = readFileSync("src/app/api/version/route.ts", "utf8");
  it("the version route is never cached and reports the build the bundle carries", () => {
    expect(route).toMatch(/no-store/);
    expect(route).toMatch(/NEXT_PUBLIC_BUILD_SHA/);
  });
  it("checks at start, on resume and every 5 minutes; reloads only when not busy, with the hard refresh", () => {
    expect(sw).toMatch(/VERSION_CHECK_MS = 5 \* 60 \* 1000/);
    expect(sw).toMatch(/visibilitychange/);
    expect(sw).toMatch(/!pendingLive \|\| appBusy\(\)/);
    expect(sw).toMatch(/await hardRefresh\(\)/);
  });
});
