import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { oldReadingTime } from "@/lib/solo-light";
import { askReaderStatus } from "@/lib/readers";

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

describe("askReaderStatus", () => {
  const old = () => new Date(Date.now() - 4 * 3600_000).toISOString();
  const fresh = () => new Date().toISOString();
  let calls: string[];
  /** Status answers in order; `settings` is the answer of the call that reaches the Solo. */
  function sumup(statuses: object[], settings: () => Response) {
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      const path = String(url).split("/readers/r1/")[1];
      calls.push(`${init?.method ?? "GET"} ${path}`);
      return path === "settings" ? settings() : Response.json({ data: statuses.shift() });
    });
  }
  beforeEach(() => {
    calls = [];
    vi.stubEnv("SUMUP_MERCHANT_CODE", "MTEST");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("contacts a silent Solo and returns the new reading", async () => {
    sumup([{ status: "ONLINE", battery_level: 1.8, last_activity: old() }, { status: "ONLINE", battery_level: 100, last_activity: fresh() }], () => Response.json({ data: {} }));
    expect((await askReaderStatus("r1"))?.batteryLevel).toBe(100);
    expect(calls).toEqual(["GET status", "GET settings", "GET status"]);
  });
  it("leaves a Solo with a recent reading alone (a payment may be running)", async () => {
    sumup([{ status: "ONLINE", battery_level: 80, last_activity: fresh() }], () => Response.json({}));
    expect((await askReaderStatus("r1"))?.batteryLevel).toBe(80);
    expect(calls).toEqual(["GET status"]);
  });
  it("does not contact an offline Solo", async () => {
    sumup([{ status: "OFFLINE", battery_level: 2, last_activity: old() }], () => Response.json({}));
    expect((await askReaderStatus("r1"))?.online).toBe(false);
    expect(calls).toEqual(["GET status"]);
  });
  it("keeps the old reading when the Solo does not answer", async () => {
    const at = old();
    sumup([{ status: "ONLINE", battery_level: 1.8, last_activity: at }], () => {
      throw new Error("timeout");
    });
    expect(await askReaderStatus("r1")).toMatchObject({ batteryLevel: 2, lastActivity: at });
  });
});
