import { describe, expect, it } from "vitest";
import { LOW_BATTERY_PERCENT, soloLight } from "@/lib/solo-light";

describe("Solo status light (Rik, 2026-12-15)", () => {
  it("green when online with enough battery (or no level reported)", () => {
    expect(soloLight(true, { online: true, batteryLevel: 80 }, false).color).toBe("green");
    expect(soloLight(true, { online: true, batteryLevel: null }, false).color).toBe("green");
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT + 0.5 }, false).color).toBe("green");
  });
  it("orange at or below the threshold while online", () => {
    expect(soloLight(true, { online: true, batteryLevel: LOW_BATTERY_PERCENT, lastActivity: new Date().toISOString() }, false)).toEqual({ color: "orange", label: "battery_low", batteryLevel: LOW_BATTERY_PERCENT });
    expect(soloLight(true, { online: true, batteryLevel: 3, lastActivity: new Date().toISOString() }, false).color).toBe("orange");
  });
  it("red when offline or no Solo chosen", () => {
    expect(soloLight(true, { online: false, batteryLevel: 2 }, false).color).toBe("red");
    expect(soloLight(false, null, false).color).toBe("red");
  });
  it("grey when the status is unknown or the call failed", () => {
    expect(soloLight(true, null, false).color).toBe("grey");
    expect(soloLight(true, undefined, false).color).toBe("grey");
    expect(soloLight(true, { online: true, batteryLevel: 90 }, true).color).toBe("grey");
  });
});
