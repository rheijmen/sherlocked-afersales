import { describe, expect, it } from "vitest";
import { LOW_BATTERY_PERCENT, soloLabel, soloLight, soloSteps } from "@/lib/solo-light";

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
    const l = soloLight(true, { online: true, batteryLevel: 7 }, false);
    expect(l.color).toBe("orange");
    expect(soloLabel(l, NL)).toBe("Batterij leeg");
    expect(soloSteps("battery_low", undefined, NL)).toEqual(["Zet de Solo in de houder of aan de lader. Betalen kan nog."]);
  });

  it("unknown (call failed, or no status on firmware below 3.3.39.0): grey, iPad wifi first, never 'Solo is off'", () => {
    expect(soloLight(true, undefined, true).color).toBe("grey");
    expect(soloLight(true, null, false)).toEqual({ color: "grey", label: "unknown" });
    const s = soloSteps("unknown", undefined, NL);
    expect(s[0]).toMatch(/iPad wifi/);
    expect(s.join(" ")).not.toMatch(/staat uit|Staat de Solo uit/);
  });

  it("unpaired: red, own words and steps; a failed call stays Unknown, not unpaired", () => {
    const l = soloLight(true, null, false, true);
    expect(l).toEqual({ color: "red", label: "unpaired" });
    expect(soloLabel(l, NL)).toBe("Niet meer gekoppeld");
    expect(soloSteps("unpaired", undefined, NL)[0]).toMatch(/niet meer gekoppeld/);
    expect(soloLight(true, null, true, true).color).toBe("grey");
  });

  it("one threshold: LOW_BATTERY_PERCENT decides both orange and the picker's Opladen", () => {
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT }, false).color).toBe("orange");
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT + 1 }, false).color).toBe("green");
  });
});
