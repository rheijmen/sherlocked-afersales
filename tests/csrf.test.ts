import { describe, expect, it } from "vitest";
import { csrfRefusal } from "@/lib/csrf";

const h = (o: Record<string, string>) => new Headers(o);
const json = { "content-type": "application/json" };

describe("csrf guard (security review 2026-12-15)", () => {
  it("never touches reads", () => {
    expect(csrfRefusal("GET", h({ "sec-fetch-site": "cross-site" }))).toBeNull();
    expect(csrfRefusal("HEAD", h({}))).toBeNull();
  });
  it("accepts a same-origin JSON write", () => {
    expect(csrfRefusal("POST", h({ ...json, "sec-fetch-site": "same-origin" }))).toBeNull();
    expect(csrfRefusal("POST", h({ "content-type": "application/json; charset=utf-8", "sec-fetch-site": "same-origin" }))).toBeNull();
  });
  it("refuses cross-site and same-site writes", () => {
    expect(csrfRefusal("POST", h({ ...json, "sec-fetch-site": "cross-site" }))).toBe("cross_site");
    expect(csrfRefusal("POST", h({ ...json, "sec-fetch-site": "same-site" }))).toBe("cross_site");
    expect(csrfRefusal("POST", h({ ...json, "sec-fetch-site": "none" }))).toBe("cross_site");
  });
  it("falls back to Origin vs host when Sec-Fetch-Site is missing (older Safari)", () => {
    expect(csrfRefusal("POST", h({ ...json, origin: "https://aftersalesshop.sherlocked.nl", host: "aftersalesshop.sherlocked.nl" }))).toBeNull();
    expect(csrfRefusal("POST", h({ ...json, origin: "https://evil.example", host: "aftersalesshop.sherlocked.nl" }))).toBe("cross_site");
    expect(csrfRefusal("POST", h({ ...json, origin: "https://x.vercel.app", host: "internal", "x-forwarded-host": "x.vercel.app" }))).toBeNull();
    expect(csrfRefusal("POST", h({ ...json, origin: "null", host: "a.nl" }))).toBe("cross_site");
  });
  it("refuses a write with neither header", () => {
    expect(csrfRefusal("POST", h(json))).toBe("cross_site");
  });
  it("refuses text/plain and form bodies", () => {
    const same = { "sec-fetch-site": "same-origin" };
    expect(csrfRefusal("POST", h({ ...same, "content-type": "text/plain" }))).toBe("content_type");
    expect(csrfRefusal("POST", h({ ...same, "content-type": "application/x-www-form-urlencoded" }))).toBe("content_type");
    expect(csrfRefusal("DELETE", h(same))).toBe("content_type");
  });
});
