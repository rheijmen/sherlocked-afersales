import { describe, expect, it } from "vitest";
import { IDLE_DEFAULT_MINUTES, idleMinutes, idleState } from "@/lib/idle";

const MIN = 60_000;

describe("idle logout (Rik 2026-12-11: 9 minutes)", () => {
  it("setting: whole minutes 1..120, otherwise 9", () => {
    expect(idleMinutes(undefined)).toBe(IDLE_DEFAULT_MINUTES);
    expect(idleMinutes("9")).toBe(9);
    expect(idleMinutes(15)).toBe(15);
    for (const bad of ["", "0", "-3", "abc", "2.5", 500]) expect(idleMinutes(bad)).toBe(9);
  });
  it("active, then one warning in the last 30 s with a countdown, then expired", () => {
    const limit = 9 * MIN;
    expect(idleState(8 * MIN, 0, limit, false)).toEqual({ phase: "active" });
    expect(idleState(9 * MIN - 30_000, 0, limit, false)).toEqual({ phase: "warn", secondsLeft: 30 });
    expect(idleState(9 * MIN - 1_500, 0, limit, false)).toEqual({ phase: "warn", secondsLeft: 2 });
    expect(idleState(9 * MIN, 0, limit, false)).toEqual({ phase: "expired" });
  });
  it("back from background or sleep after more than the limit: expired at once, no warning first", () => {
    expect(idleState(40 * MIN, 0, 9 * MIN, false)).toEqual({ phase: "expired" });
  });
  it("never during a payment on the Solo", () => {
    expect(idleState(40 * MIN, 0, 9 * MIN, true)).toEqual({ phase: "active" });
  });
});
