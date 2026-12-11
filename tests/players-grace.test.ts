import { describe, expect, it } from "vitest";
import { PLAYERS_NOW_GRACE_MINUTES_DEFAULT, playersNowGraceMinutes } from "@/config/app";
import { whenOf } from "@/lib/quinbook/bookings";

// Rik via the sumup stream (2026-12-11, ~15:50): all four rooms showed "Geen boeking" under "Speelt nu"
// because the 14:00 groups had ended and the 16:00 groups had not started.
const b = { start: "2026-12-11T13:00:00.000Z", end: "2026-12-11T14:00:00.000Z" }; // 14:00-15:00 Amsterdam, 60 min
const at = (iso: string) => new Date(iso);

describe("Players: 'Speelt nu' grace after the computed end", () => {
  it("default 30 minutes; PLAYERS_NOW_GRACE_MINUTES overrides with whole minutes 0..120", () => {
    expect(PLAYERS_NOW_GRACE_MINUTES_DEFAULT).toBe(30);
    expect(playersNowGraceMinutes({})).toBe(30);
    expect(playersNowGraceMinutes({ PLAYERS_NOW_GRACE_MINUTES: "45" })).toBe(45);
    expect(playersNowGraceMinutes({ PLAYERS_NOW_GRACE_MINUTES: "0" })).toBe(0);
    for (const bad of ["-1", "abc", "2.5", "500"]) expect(playersNowGraceMinutes({ PLAYERS_NOW_GRACE_MINUTES: bad })).toBe(30);
  });
  it("the 14:00 group at 15:20 (20 min after its end): 'now' for Players, still 'done' (= 'Net klaar') for the voucher picker", () => {
    expect(whenOf(b, at("2026-12-11T14:20:00Z"), 30)).toBe("now");
    expect(whenOf(b, at("2026-12-11T14:20:00Z"))).toBe("done");
  });
  it("after the grace it moves to 'Al gespeeld'; before the start it is 'next' as before", () => {
    expect(whenOf(b, at("2026-12-11T14:30:00Z"), 30)).toBe("done");
    expect(whenOf(b, at("2026-12-11T14:29:59Z"), 30)).toBe("now");
    expect(whenOf(b, at("2026-12-11T12:59:00Z"), 30)).toBe("next");
    expect(whenOf(b, at("2026-12-11T13:30:00Z"), 30)).toBe("now");
  });
});
