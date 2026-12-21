import { describe, expect, it } from "vitest";
import { failedOutcome } from "@/lib/pay-outcome";

// Cancel vs decline on the tablet (Rik, 2026-12-16: a cancel showed "3 keer geweigerd").
describe("failed sale on the tablet", () => {
  it("a cancel never reaches the failure screen", () => {
    expect(failedOutcome("cancelled", 1, false)).toEqual({ kind: "cancelled" });
    expect(failedOutcome("cancelled", 3, false)).toEqual({ kind: "cancelled" });
    // The host tapped Annuleer while a poll was under way: whatever that poll says, it is the cancel.
    expect(failedOutcome("declined", 1, true)).toEqual({ kind: "cancelled" });
  });
  it("only real declines mention another card, with the real count", () => {
    expect(failedOutcome("declined", 3, false)).toEqual({ kind: "fail", declines: 3 });
    expect(failedOutcome("declined", 1, false)).toEqual({ kind: "fail", declines: 1 });
    for (const e of ["timeout", "error", "retry_not_started", null]) expect(failedOutcome(e, 2, false)).toEqual({ kind: "fail", declines: 0 });
  });
});
