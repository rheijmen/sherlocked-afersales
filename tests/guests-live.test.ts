import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
const quinbookGet = vi.fn();
vi.mock("@/lib/quinbook/client", () => ({ quinbookGet: (p: string) => quinbookGet(p) }));
import { amsterdamToIso, toBookings, whenOf } from "@/lib/quinbook/bookings";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
  quinbookGet.mockReset();
});

const orders = [
  { iOrder: 1, serviceAt: "2026-12-10 18:00:00", customer: { firstName: "Sanne", lastName: "Vermeulen", emailAddress: "sanne@example.com" }, orderItems: [{ iEvent: 12770, quantity: 4, skuName: "Weekdays" }, { iEvent: 999, quantity: 1 }] },
  { iOrder: 2, serviceAt: "2026-12-10 17:00:00", customer: { firstName: "Tom", lastName: "Willems", emailAddress: "tom@example.com" }, orderItems: [{ iEvent: 12943, quantity: 3, skuName: "Weekends" }] },
  { iOrder: 3, cancelled: true, serviceAt: "2026-12-10 17:00:00", customer: { firstName: "X" }, orderItems: [{ iEvent: 12943, quantity: 2 }] },
  { iOrder: 4, serviceAt: "2026-12-11 10:00:00", customer: { firstName: "Y" }, orderItems: [{ iEvent: 14287, quantity: 2 }] },
];

describe("today's bookings from Quinbook (read-only)", () => {
  it("Amsterdam wall time -> UTC (winter CET)", () => {
    expect(amsterdamToIso("2026-12-10 18:00:00")).toBe("2026-12-10T17:00:00.000Z");
    expect(amsterdamToIso("2026-07-10 18:00:00")).toBe("2026-07-10T16:00:00.000Z");
  });
  it("one row per order and room, room order fixed, cancelled and other days skipped, masked email", () => {
    const b = toBookings(orders, "2026-12-10");
    expect(b.map((x) => [x.room, x.shortName, x.players, x.maskedEmail, x.weekend])).toEqual([
      ["The Architect", "Tom W.", 3, expect.stringContaining("@"), true],
      ["The Vault", "Sanne V.", 4, expect.stringContaining("@"), false],
    ]);
    expect(b.every((x) => !x.maskedEmail.includes("sanne@") && !x.maskedEmail.includes("tom@"))).toBe(true);
    expect(b[1].end).toBe("2026-12-10T18:20:00.000Z"); // Vault 80 minutes
  });
  it("played / playing / still to start", () => {
    const b = { start: "2026-12-10T17:00:00.000Z", end: "2026-12-10T18:00:00.000Z" };
    expect(whenOf(b, new Date("2026-12-10T16:59:00Z"))).toBe("next");
    expect(whenOf(b, new Date("2026-12-10T17:30:00Z"))).toBe("now");
    expect(whenOf(b, new Date("2026-12-10T18:00:00Z"))).toBe("done");
  });
  it("an error never carries the searched email", async () => {
    quinbookGet.mockRejectedValue(Object.assign(new Error("Quinbook GET /v2/order?...search=sanne%40example.com failed (HTTP 500)"), { status: 500 }));
    const { todaysBookingByEmail } = await import("@/lib/quinbook/bookings");
    const err = await todaysBookingByEmail("sanne@example.com").catch((e: Error) => e);
    expect(String(err)).toBe("Error: Quinbook order list failed (HTTP 500)");
  });
});

describe("guest data only behind the access check", () => {
  const call = async (headers: Record<string, string> = {}) => {
    const { GET } = await import("@/app/api/guests/route");
    return GET(new Request("https://x/api/guests", { headers }));
  };
  it("gate off (DEVICE_GATE=off), live: 503 and Quinbook is never called", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("DEVICE_GATE", "off");
    const res = await call({ "x-aftersales-access": "ip" }); // a forged header does not help either
    expect([res.status, (await res.json()).reason]).toEqual([503, "access_check_off"]);
    expect(quinbookGet).not.toHaveBeenCalled();
  });
  it("gate on but the proxy did not mark the request: 401", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("DEVICE_GATE", "on");
    const res = await call();
    expect([res.status, (await res.json()).reason]).toEqual([401, "not_allowed"]);
    expect(quinbookGet).not.toHaveBeenCalled();
  });
  it("gate on and whitelisted (proxy header): today's guests with group size, no full email", async () => {
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T16:30:00Z"));
    quinbookGet.mockResolvedValue(orders);
    const res = await call({ "x-aftersales-access": "ip" });
    vi.useRealTimers();
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body.guests.map((g: { room: string; players: number; when: string }) => [g.room, g.players, g.when])).toEqual([
      ["The Architect", 3, "now"], // 17:00-18:00 local, now 17:30
      ["The Vault", 4, "next"],
    ]);
    expect(JSON.stringify(body)).not.toMatch(/sanne@example\.com|tom@example\.com|Vermeulen|Willems/);
  });
  it("demo data stays available (fake)", async () => {
    vi.stubEnv("DATA_MODE", "demo");
    vi.stubEnv("DEVICE_GATE", "off");
    expect((await call()).status).toBe(200);
  });
});

describe("guest list server cache (stale-while-revalidate)", () => {
  it("first call loads; within 45 s fresh; later served stale with a background refresh; parallel calls share one read", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T16:00:00Z"));
    quinbookGet.mockResolvedValue(orders);
    const { todaysBookingsSWR } = await import("@/lib/quinbook/bookings");
    const [a, b] = await Promise.all([todaysBookingsSWR(), todaysBookingsSWR()]);
    expect([a.source, b.source]).toEqual(["load", "load"]);
    expect(quinbookGet).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date("2026-12-10T16:00:30Z"));
    expect((await todaysBookingsSWR()).source).toBe("fresh");
    vi.setSystemTime(new Date("2026-12-10T16:02:00Z"));
    const jobs: (() => Promise<unknown>)[] = [];
    const r = await todaysBookingsSWR(new Date(), (w) => jobs.push(w));
    expect(r.source).toBe("stale");
    expect(jobs).toHaveLength(1);
    await jobs[0]();
    expect(quinbookGet).toHaveBeenCalledTimes(2);
    vi.setSystemTime(new Date("2026-12-10T16:10:00Z"));
    expect((await todaysBookingsSWR(new Date(), () => {})).source).toBe("load"); // older than 5 min: read now
    vi.useRealTimers();
  });
});

describe("room tile picks the right booking (Rik's bug report, 2026-12-10 18:29)", () => {
  it("Net klaar = 16:00, Speelt nu = 18:00, Begint straks = 20:00 for the Vault", async () => {
    const { bookingsFor } = await import("@/lib/format");
    const now = new Date("2026-12-10T17:29:00Z"); // 18:29 Amsterdam
    const slots = [10, 12, 14, 16, 18, 20].map((h) => {
      const start = amsterdamToIso(`2026-12-10 ${String(h).padStart(2, "0")}:00:00`)!;
      const end = new Date(Date.parse(start) + 80 * 60000).toISOString();
      return { room: "The Vault", start, when: whenOf({ start, end }, now), h };
    });
    expect(bookingsFor(slots, "The Vault", "done")[0].h).toBe(16);
    expect(bookingsFor(slots, "The Vault", "done").map((b) => b.h)).toEqual([16, 14, 12, 10]);
    expect(bookingsFor(slots, "The Vault", "now")[0].h).toBe(18);
    expect(bookingsFor(slots, "The Vault", "next")[0].h).toBe(20);
  });
});
