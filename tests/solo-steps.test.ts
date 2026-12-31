import { describe, expect, it } from "vitest";
import { LOW_BATTERY_PERCENT, nextAlarm, soloAlert, soloLabel, soloLight, soloSteps } from "@/lib/solo-light";

const NL = (nl: string) => nl;
const EN = (_nl: string, en: string) => en;

describe("Solo status in the card reader modal (Rik, 2026-12-30)", () => {
  it("online: green, Verbonden, no steps needed", () => {
    const l = soloLight(true, { online: true, batteryLevel: 80 }, false);
    expect(l.color).toBe("green");
    expect(soloLabel(l, NL)).toBe("Verbonden");
    expect(soloLabel(l, EN)).toBe("Connected");
  });

  it("offline: red, power first, then charge, wifi, restart, manager", () => {
    const live = { online: false, batteryLevel: 60, connectionType: "Wi-Fi" };
    const l = soloLight(true, live, false);
    expect(l).toEqual({ color: "red", label: "not_connected" });
    expect(soloLabel(l, NL)).toBe("Niet verbonden");
    const s = soloSteps("not_connected", live, NL);
    expect(s).toHaveLength(5);
    expect(s[0]).toMatch(/aan-knop/);
    expect(s[1]).toMatch(/lader/);
    expect(s[2]).toMatch(/wifi-router/);
    expect(s[4]).toMatch(/manager/);
  });

  it("offline with a low last battery: the charging step comes first (not stated as fact)", () => {
    const s = soloSteps("not_connected", { online: false, batteryLevel: LOW_BATTERY_PERCENT - 4 }, NL);
    expect(s[0]).toMatch(/^Batterij leeg\?/);
    expect(s[1]).toMatch(/aan-knop/);
    expect(s.join(" ")).not.toMatch(/\d+%/);
  });

  it("offline on mobile data (SumUp connection_type lte/umts/edge/gprs): mobile tip, not the router", () => {
    const s = soloSteps("not_connected", { online: false, batteryLevel: null, connectionType: "lte" }, NL);
    expect(s.join(" ")).toMatch(/mobiel bereik/);
    expect(s.join(" ")).not.toMatch(/router/);
  });

  it("battery low: orange, one charging step", () => {
    const l = soloLight(true, { online: true, batteryLevel: 7, lastActivity: new Date().toISOString() }, false);
    expect(l.color).toBe("orange");
    expect(soloLabel(l, NL)).toBe("Batterij bijna leeg");
    expect(soloSteps("battery_low", undefined, NL)[0]).toBe("Zet de Solo in de houder of aan de lader.");
    expect(soloSteps("battery_low", { online: true, batteryLevel: 7, lastActivity: new Date().toISOString() }, NL)[0]).toBe("Zet de Solo in de houder of aan de lader. Betalen kan nog.");
    expect(soloSteps("battery_low", { online: true, batteryLevel: 7, lastActivity: null }, NL)[0]).not.toMatch(/Betalen kan nog/);
  });

  it("unknown (call failed, or no status on firmware below 3.3.39.0): grey, iPad wifi first, never 'Solo is off'", () => {
    expect(soloLight(true, undefined, true).color).toBe("grey");
    expect(soloLight(true, null, false)).toEqual({ color: "grey", label: "unknown" });
    const s = soloSteps("unknown", undefined, NL);
    expect(s[0]).toMatch(/iPad wifi/);
    expect(s.join(" ")).not.toMatch(/staat uit|Staat de Solo uit/);
  });

  it("unpaired: red, own words and steps; a failed call stays Unknown, not unpaired", () => {
    const l = soloLight(true, null, false, { unpaired: true });
    expect(l).toEqual({ color: "red", label: "unpaired" });
    expect(soloLabel(l, NL)).toBe("Niet meer gekoppeld");
    expect(soloSteps("unpaired", undefined, NL)[0]).toMatch(/niet meer gekoppeld/);
    expect(soloLight(true, null, true, { unpaired: true }).color).toBe("grey");
  });

  it("one threshold: LOW_BATTERY_PERCENT decides both orange and the picker's Opladen", () => {
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT, lastActivity: new Date().toISOString() }, false).color).toBe("orange");
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT + 1, lastActivity: new Date().toISOString() }, false).color).toBe("green");
  });
});

describe("Solo lamp on Settings (Rik, 2026-12-30)", () => {
  const now = Date.parse("2026-12-30T10:37:00Z");
  const on = (batteryLevel: number, lastActivity: string | null = "2026-12-30T10:36:00Z") => ({ online: true, batteryLevel, lastActivity });

  it("orange at 20, still on at 24 once low, out at 25; not low at 24 from green", () => {
    expect(soloLight(true, on(20), false, { now }).color).toBe("orange");
    expect(soloLight(true, on(24), false, { now, wasLow: true }).color).toBe("orange");
    expect(soloLight(true, on(25), false, { now, wasLow: true }).color).toBe("green");
    expect(soloLight(true, on(24), false, { now }).color).toBe("green");
  });

  it("old low reading, ONLINE (Alchemist: SumUp kept 1.8% from 08:26, real 100%): green, no alarm", () => {
    const live = { online: true, batteryLevel: 1.8, lastActivity: "2026-12-30T08:26:29Z" };
    const l = soloLight(true, live, false, { now });
    expect(l).toEqual({ color: "green", label: "connected" });
    expect(nextAlarm(nextAlarm(0, l, true).badCount, l, true).alarm).toBeNull();
    // also when the previous reading was low: an old value never keeps it orange
    expect(soloLight(true, live, false, { now, wasLow: true }).color).toBe("green");
  });

  it("a low reading without a time counts as old: no orange", () => {
    expect(soloLight(true, { online: true, batteryLevel: 5, lastActivity: null }, false, { now }).color).toBe("green");
  });

  it("OFFLINE with an old low reading: red (OFFLINE), charging step first only as order", () => {
    const live = { online: false, batteryLevel: 1.8, lastActivity: "2026-12-30T08:26:29Z" };
    expect(soloLight(true, live, false, { now }).color).toBe("red");
    expect(soloSteps("not_connected", live, NL)[0]).toMatch(/^Batterij leeg\?/);
  });

  it("a healthy Solo idle for hours (98%, last_activity hours old): green, no alarm", () => {
    const l = soloLight(true, on(98, "2026-12-30T02:00:00Z"), false, { now });
    expect(l.color).toBe("green");
    expect(nextAlarm(5, l, true)).toEqual({ badCount: 0, alarm: null });
  });

  it("red wins over orange: OFFLINE with a low battery is red", () => {
    expect(soloLight(true, { online: false, batteryLevel: 5 }, false, { now }).color).toBe("red");
  });

  it("iPad offline: red with its own words, never blamed on the Solo", () => {
    const l = soloLight(true, undefined, false, { ipadOffline: true });
    expect(l).toEqual({ color: "red", label: "ipad_offline" });
    expect(soloLabel(l, NL)).toBe("iPad heeft geen internet");
    expect(soloAlert(l, true, NL)).toEqual(["iPad heeft geen internet", "Controleer de wifi"]);
    expect(soloSteps("ipad_offline", undefined, NL)[0]).toMatch(/niet aan de Solo/);
  });

  it("blinks after two bad readings, not after one; goes out on the first good one", () => {
    const red = soloLight(true, { online: false, batteryLevel: 50 }, false);
    const green = soloLight(true, on(80), false, { now });
    let st = nextAlarm(0, red, true);
    expect(st.alarm).toBeNull();
    st = nextAlarm(st.badCount, red, true);
    expect(st.alarm).toBe("red");
    st = nextAlarm(st.badCount, green, true);
    expect(st).toEqual({ badCount: 0, alarm: null });
  });

  it("orange alarms too after two readings; grey (unknown) never", () => {
    const orange = soloLight(true, on(10), false, { now });
    expect(nextAlarm(nextAlarm(0, orange, true).badCount, orange, true).alarm).toBe("orange");
    const grey = soloLight(true, null, false);
    expect(nextAlarm(nextAlarm(0, grey, true).badCount, grey, true).alarm).toBeNull();
  });

  it("no Solo chosen: red at once (no reading needed)", () => {
    expect(nextAlarm(0, soloLight(false, null, false), false).alarm).toBe("red");
  });

  it("problem and fix per state, NL and EN; none for green or grey", () => {
    const orange = soloLight(true, on(10), false, { now });
    const red = soloLight(true, { online: false, batteryLevel: 50 }, false);
    expect(soloAlert(orange, true, NL)).toEqual(["Solo bijna leeg", "Zet hem aan de lader"]);
    expect(soloAlert(orange, true, EN)).toEqual(["Solo battery low", "Put it on the charger"]);
    expect(soloAlert(red, true, NL)).toEqual(["Solo niet verbonden", "Tik voor hulp"]);
    expect(soloAlert(red, true, EN)).toEqual(["Solo not connected", "Tap for help"]);
    expect(soloAlert(soloLight(true, null, false, { unpaired: true }), true, NL)?.[0]).toBe("Solo niet meer gekoppeld");
    expect(soloAlert(soloLight(false, null, false), false, NL)).toEqual(["SumUp is niet gekozen", "Tik om te kiezen"]);
    expect(soloAlert(soloLight(true, on(80), false, { now }), true, NL)).toBeNull();
    expect(soloAlert(soloLight(true, null, false), true, NL)).toBeNull();
  });
});
