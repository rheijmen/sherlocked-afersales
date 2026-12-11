import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A new deploy must always reach the tablet (Rik, 2026-12-10): the worker's cache names follow the
// build sha passed in the script URL, and the page registers /sw.js?v=<sha>.
describe("service worker versioning", () => {
  const sw = readFileSync("public/sw.js", "utf8");
  const reg = readFileSync("src/components/ServiceWorker.tsx", "utf8");
  it("cache names come from ?v=, not a hand-bumped constant", () => {
    expect(sw).toMatch(/searchParams\.get\("v"\)/);
    expect(sw).not.toMatch(/const VERSION = "v\d+"/);
  });
  it("the page registers with the build sha and reloads when a new worker takes over", () => {
    expect(reg).toMatch(/\/sw\.js\?v=\$\{encodeURIComponent\(BUILD_SHA\)\}/);
    expect(reg).toMatch(/controllerchange/);
  });
  it("navigations skip the HTTP cache; skipWaiting and clients.claim stay", () => {
    expect(sw).toMatch(/fetch\(request, \{ cache: "no-store" \}\)/);
    expect(sw).toMatch(/skipWaiting\(\)/);
    expect(sw).toMatch(/clients\.claim\(\)/);
  });
});
