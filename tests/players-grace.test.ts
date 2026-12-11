import { describe, expect, it } from "vitest";
import { PLAYERS_NOW_GRACE_MINUTES_DEFAULT, playersNowGraceMinutes } from "@/config/app";
import { playersWhenOf, whenOf } from "@/lib/quinbook/bookings";

// Rik (2026-12-11): "Ik zou zeggen uitloop tot het volgende slot. Dan zitten we safe."
// Times in UTC; Amsterdam = UTC+1 in December. Architect = 60 min.
const g14 = { room: "The Architect", start: "2026-12-11T13:00:00.000Z", end: "2026-12-11T14:00:00.000Z" }; // 14:00-15:00
const g16 = { room: "The Architect", start: "2026-12-11T15:00:00.000Z", end: "2026-12-11T16:00:00.000Z" }; // 16:00-17:00
const vault16 = { room: "The Vault", start: "2026-12-11T15:00:00.000Z", end: "2026-12-11T16:20:00.000Z" };
const day = [g14, g16, vault16];
const at = (hhmmAmsterdam: string) => new Date(`2026-12-11T${String(Number(hhmmAmsterdam.slice(0, 2)) - 1).padStart(2, "0")}:${hhmmAmsterdam.slice(3)}:00Z`);
const CAP = 90;

describe("Players: 'Speelt nu' until the next booked group in the same room", () => {
  it("cap setting: default 90 minutes, PLAYERS_NOW_GRACE_MINUTES overrides (0..120)", () => {
    expect(PLAYERS_NOW_GRACE_MINUTES_DEFAULT).toBe(90);
    expect(playersNowGraceMinutes({})).toBe(90);
    expect(playersNowGraceMinutes({ PLAYERS_NOW_GRACE_MINUTES: "60" })).toBe(60);
    for (const bad of ["-1", "abc", "2.5", "500"]) expect(playersNowGraceMinutes({ PLAYERS_NOW_GRACE_MINUTES: bad })).toBe(90);
  });
  it("Rik's case: 14:00 group, next group 16:00 -> at 15:50 'now', at 16:00 'Al gespeeld'", () => {
    expect(playersWhenOf(g14, day, at("15:50"), CAP)).toBe("now");
    expect(playersWhenOf(g14, day, at("16:00"), CAP)).toBe("done");
    expect(playersWhenOf(g16, day, at("16:00"), CAP)).toBe("now");
  });
  it("exactly one group per room is 'now' once the next has started; other rooms do not count", () => {
    for (const t of ["14:30", "15:30", "15:59", "16:00", "16:30"]) {
      const nowInArchitect = [g14, g16].filter((b) => playersWhenOf(b, day, at(t), CAP) === "now");
      expect(nowInArchitect.length).toBeLessThanOrEqual(1);
    }
    // The Vault group at 16:00 does not end the Architect 14:00 group early (different room).
    expect(playersWhenOf(g14, [g14, vault16], at("15:50"), CAP)).toBe("now");
  });
  it("last group of the day / long gap: capped at the computed end + cap", () => {
    expect(playersWhenOf(g16, day, at("18:29"), CAP)).toBe("now"); // end 17:00 + 90 min = 18:30
    expect(playersWhenOf(g16, day, at("18:30"), CAP)).toBe("done");
    expect(playersWhenOf(g14, [g14], at("16:29"), CAP)).toBe("now"); // no next group: 15:00 + 90
    expect(playersWhenOf(g14, [g14], at("16:30"), CAP)).toBe("done");
  });
  it("before the start: 'next'; the voucher picker (whenOf) is unchanged: 'done' right after the end", () => {
    expect(playersWhenOf(g16, day, at("15:59"), CAP)).toBe("next");
    expect(whenOf(g14, at("15:20"))).toBe("done");
  });
});
