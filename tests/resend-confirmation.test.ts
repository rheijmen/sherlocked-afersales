import { describe, expect, it } from "vitest";
import type { BookingInfo } from "@/lib/players";
import { RESEND_COOLDOWN_MS, resendConfirmation, type ResendDeps } from "@/lib/resend-confirmation";

// "Verstuur mail opnieuw" (Rik, 2026-12-30).
const booking = (ref: string, maskedEmail = "a***@b.nl") => ({ ref, maskedEmail }) as unknown as BookingInfo;
function setup(over: Partial<ResendDeps> = {}, known = [booking("qb-100-1-5"), booking("qb-100-2-9"), booking("qb-200-1-5", "")]) {
  const sent: number[] = [];
  const logs: string[] = [];
  const clock = { t: 1_000_000 };
  const deps: ResendDeps = {
    guard: async (b) => {
      const hit = known.find((x) => x.ref === b.bookingRef);
      if (b.hostId !== "h") return { ok: false, status: 403, error: "unknown_host" };
      return hit ? { ok: true, booking: hit, add: 1, hostId: "h" } : { ok: false, status: 404, error: "unknown_booking" };
    },
    demo: false,
    ordersEnabled: true,
    send: async (n) => (sent.push(n), { success: true }),
    sentAt: new Map(),
    now: () => clock.t,
    log: (e, d) => void logs.push(e + JSON.stringify(d)),
    ...over,
  };
  return { sent, logs, clock, run: (bookingRef: string, hostId = "h") => resendConfirmation({ hostId, bookingRef }, deps) };
}

describe("resend the booking confirmation", () => {
  it("asks Quinbook for that order and logs no address", async () => {
    const t = setup();
    expect(await t.run("qb-100-1-5")).toEqual({ status: 200, body: { ok: true } });
    expect(t.sent).toEqual([100]);
    expect(t.logs.join()).not.toContain("@");
  });
  it("one mail per order per minute, also for its second room; then again", async () => {
    const t = setup();
    await t.run("qb-100-1-5");
    expect((await t.run("qb-100-2-9")).status).toBe(429);
    t.clock.t += RESEND_COOLDOWN_MS;
    expect((await t.run("qb-100-1-5")).status).toBe(200);
    expect(t.sent).toEqual([100, 100]);
  });
  it("sends nothing for an unknown host, another booking, no address, or with orders off", async () => {
    const t = setup();
    expect((await t.run("qb-100-1-5", "x")).status).toBe(403);
    expect((await t.run("qb-999-1-5")).status).toBe(404);
    expect((await t.run("qb-200-1-5")).status).toBe(422);
    expect(t.sent).toEqual([]);
    const off = setup({ ordersEnabled: false });
    expect((await off.run("qb-100-1-5")).status).toBe(503);
    expect(off.sent).toEqual([]);
  });
  it("a failed send is reported and can be tried again at once", async () => {
    let n = 0;
    const t = setup({ send: async () => (n++ ? { success: true } : Promise.reject(new Error("HTTP 500"))) });
    expect(await t.run("qb-100-1-5")).toMatchObject({ status: 502, body: { error: "quinbook" } });
    expect((await t.run("qb-100-1-5")).status).toBe(200);
  });
  it("demo mails nobody", async () => {
    const t = setup({ demo: true }, [booking("demo-1")]);
    expect((await t.run("demo-1")).body).toEqual({ ok: true, simulated: true });
    expect(t.sent).toEqual([]);
  });
});
