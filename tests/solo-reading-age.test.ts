import { describe, expect, it } from "vitest";
import { oldReadingTime } from "@/lib/solo-light";

// Rik, 2026-12-30: the app showed 2% for a Solo that was at 100%; the reading was from 09:26.
describe("oldReadingTime", () => {
  const now = Date.parse("2026-12-30T12:27:00Z"); // 13:27 in Amsterdam
  it("gives the Amsterdam time of an old reading, with the day when it is not today", () => {
    expect(oldReadingTime("2026-12-30T08:26:00Z", now)).toBe("09:26");
    expect(oldReadingTime("2026-12-29T22:30:00Z", now)).toBe("29-12 23:30");
    expect(oldReadingTime("2026-12-29T23:10:00Z", now)).toBe("00:10");
  });
  it("gives nothing for a recent reading or an unknown time", () => {
    expect(oldReadingTime("2026-12-30T12:20:00Z", now)).toBeNull();
    expect(oldReadingTime(null, now)).toBeNull();
    expect(oldReadingTime("not a date", now)).toBeNull();
  });
});
