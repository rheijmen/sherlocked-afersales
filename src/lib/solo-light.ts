// The Solo's status light (Rik, 2026-12-15), from SumUp's reader status
// (GET .../readers/{id}/status: data.status ONLINE/OFFLINE, data.battery_level 0-100, data.connection_type;
// SumUp gives no "charging" field, so a low level is the only battery signal. OFFLINE keeps the last
// state, so it cannot tell "battery empty" from "no network").
// One source for the light, its words and the help steps (Rik, 2026-12-30): the menu row, the card
// reader modal, the payment error and Help all use these functions.

/** At or below this battery level a Solo counts as low ("Batterij leeg" / charging step first). */
export const LOW_BATTERY_PERCENT = 10;

export type SoloLight =
  | { color: "green"; label: "connected" }
  | { color: "orange"; label: "battery_low"; batteryLevel: number }
  | { color: "red"; label: "not_connected" }
  | { color: "red"; label: "unpaired" }
  | { color: "grey"; label: "unknown" };

export type ReaderLive = { online: boolean; batteryLevel: number | null; connectionType?: string | null } | null;

/**
 * - no Solo chosen, or SumUp says OFFLINE: red "Niet verbonden" (action: Verbinden)
 * - the chosen Solo is no longer in the paired list: red "Niet meer gekoppeld"
 * - online with battery at or below LOW_BATTERY_PERCENT: orange "Batterij leeg" (Opladen in houder)
 * - online otherwise: green "Verbonden"
 * - status call failed or SumUp gives no status (firmware below 3.3.39.0, demo): grey "Onbekend"
 */
export function soloLight(hasReader: boolean, live: ReaderLive | undefined, failed: boolean, unpaired = false): SoloLight {
  if (!hasReader) return { color: "red", label: "not_connected" };
  if (failed) return { color: "grey", label: "unknown" };
  if (unpaired) return { color: "red", label: "unpaired" };
  if (!live) return { color: "grey", label: "unknown" };
  if (!live.online) return { color: "red", label: "not_connected" };
  if (isLowBattery(live.batteryLevel)) return { color: "orange", label: "battery_low", batteryLevel: live.batteryLevel as number };
  return { color: "green", label: "connected" };
}

export const isLowBattery = (level: number | null | undefined): boolean => level != null && level <= LOW_BATTERY_PERCENT;

type L = (nl: string, en: string) => string;

/** The words next to the light. `null` = still checking. */
export function soloLabel(light: SoloLight | null, L: L): string {
  switch (light?.label) {
    case "connected":
      return L("Verbonden", "Connected");
    case "battery_low":
      return L("Batterij leeg", "Battery low");
    case "not_connected":
      return L("Niet verbonden", "Not connected");
    case "unpaired":
      return L("Niet meer gekoppeld", "No longer paired");
    case "unknown":
      return L("Onbekend", "Unknown");
    default:
      return L("Controleren…", "Checking…");
  }
}

/** Mobile data per SumUp's connection_type values (lte, umts, edge, gprs). */
const MOBILE = new Set(["lte", "umts", "edge", "gprs"]);

export type SoloProblem = "not_connected" | "battery_low" | "unknown" | "unpaired";

/**
 * Short steps for a Solo that is not green, most likely cause first, one line each.
 * `live` is the last status SumUp kept: its battery level only moves the charging step first and its
 * connection type only picks the wifi or mobile tip; neither is stated as fact.
 */
export function soloSteps(problem: SoloProblem, live: ReaderLive | undefined, L: L): string[] {
  if (problem === "battery_low") return [L("Zet de Solo in de houder of aan de lader. Betalen kan nog.", "Put the Solo in its holder or on the charger. Payments still work.")];
  if (problem === "unpaired")
    return [L("Deze Solo is niet meer gekoppeld aan de app.", "This Solo is no longer paired with the app."), L("Kies een andere Solo of koppel hem opnieuw.", "Choose another Solo or pair it again.")];
  if (problem === "unknown")
    return [
      L("Kijk of de iPad wifi heeft (wifi-teken bovenaan).", "Check the iPad has wifi (wifi sign at the top)."),
      L("Tik Opnieuw controleren.", "Tap Check again."),
      L("Blijft het Onbekend maar lukt betalen? Dan is er niets aan de hand.", "Still Unknown but payments work? Then all is fine."),
    ];
  const mobile = MOBILE.has((live?.connectionType ?? "").toLowerCase());
  const power = L("Staat de Solo uit? Druk op de aan-knop tot het scherm aangaat.", "Is the Solo off? Press the power button until the screen lights up.");
  const charge = L("Batterij leeg? Zet hem in de houder of aan de lader.", "Battery empty? Put it in its holder or on the charger.");
  const network = mobile
    ? L("Staat hij aan? Ga naar een plek met beter mobiel bereik.", "Is it on? Move to a spot with better mobile signal.")
    : L("Staat hij aan? Ga dichter bij de wifi-router staan.", "Is it on? Move closer to the wifi router.");
  const first = isLowBattery(live?.batteryLevel) ? [charge, power] : [power, charge];
  return [
    ...first,
    network,
    L("Nog niet? Zet de Solo uit en weer aan.", "Still not? Switch the Solo off and on again."),
    L("Nog niet? Meld het de manager.", "Still not? Tell the manager."),
  ];
}
