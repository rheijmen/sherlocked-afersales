// The Solo's status light in the menu (Rik, 2026-12-15), from SumUp's reader status
// (GET .../readers/{id}/status: data.status ONLINE/OFFLINE, data.battery_level 0-100; SumUp gives no
// "charging" field, so a low level is the only battery signal).

/** At or below this battery level an online Solo counts as "Batterij leeg". */
export const LOW_BATTERY_PERCENT = 10;

export type SoloLight =
  | { color: "green"; label: "connected" }
  | { color: "orange"; label: "battery_low"; batteryLevel: number }
  | { color: "red"; label: "not_connected" }
  | { color: "grey"; label: "unknown" };

export type ReaderLive = { online: boolean; batteryLevel: number | null } | null;

/**
 * - no Solo chosen, or SumUp says OFFLINE: red "Niet verbonden" (action: Verbinden)
 * - online with battery at or below LOW_BATTERY_PERCENT: orange "Batterij leeg" (Opladen in houder)
 * - online otherwise: green "Verbonden"
 * - status call failed or SumUp gives no status (older firmware, demo): grey "Onbekend" (Refresh)
 */
export function soloLight(hasReader: boolean, live: ReaderLive | undefined, failed: boolean): SoloLight {
  if (!hasReader) return { color: "red", label: "not_connected" };
  if (failed || !live) return { color: "grey", label: "unknown" };
  if (!live.online) return { color: "red", label: "not_connected" };
  if (live.batteryLevel != null && live.batteryLevel <= LOW_BATTERY_PERCENT) return { color: "orange", label: "battery_low", batteryLevel: live.batteryLevel };
  return { color: "green", label: "connected" };
}
