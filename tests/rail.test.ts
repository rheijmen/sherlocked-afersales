import { describe, expect, it } from "vitest";
import { railLocked } from "@/lib/rail";

describe("rail lock (security/e2e review 2026-12-15)", () => {
  it("locks while a payment runs and after a completed sale", () => {
    expect(railLocked("pay")).toBe(true);
    expect(railLocked("done")).toBe(true);
  });
  it("stays open in every other step", () => {
    for (const s of [null, "guest", "nopay", "fail", "repair", "unknown"]) expect(railLocked(s)).toBe(false);
  });
});
