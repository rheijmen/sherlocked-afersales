// The Solo's status light (Rik, 2026-12-15 / 2026-12-30), from SumUp's reader status
// (GET .../readers/{id}/status: data.status ONLINE/OFFLINE, battery_level 0-100, connection_type,
// last_activity). SumUp gives no "charging" field, and OFFLINE keeps the last state, so it cannot tell
// "battery empty" from "no network". Every value is the LAST one the Solo sent: a battery level with an
// old last_activity says nothing about the battery now (Alchemist, 2026-12-30: SumUp kept 1.8% from 08:26
// while the Solo was at 100%). So only a recent reading (isRecent) can make the light orange.
// One source for the light, its words, the help steps and the rail alarm: the menu row, the card
// reader modal, the payment error, Help and the rail all use these functions.

/** At or below this battery level a Solo counts as low (Rik, 2026-12-30: 20, time to act). */
export const LOW_BATTERY_PERCENT = 20;
/** Once low, it counts as low until the level reaches this (no flicker around 20). */
export const LOW_BATTERY_CLEAR_PERCENT = 25;
/**
 * A reading older than this is old: its battery level never makes the light orange or red, and the
 * screens ask to check the Solo when that old level is low. SumUp documents no heartbeat; read-only samples (2026-12-30,
 * docs/streams/app.md "Solo last_activity samples") showed a healthy idle Solo silent for hours, and
 * GET settings does not renew the reading. Silence alone is normal and never alarms.
 */
export const STALE_ACTIVITY_MS = 30 * 60 * 1000;

export type SoloLabel = "connected" | "battery_low" | "not_connected" | "unpaired" | "ipad_offline" | "unknown";
export type SoloLight =
  | { color: "green"; label: "connected" }
  | { color: "orange"; label: "battery_low"; batteryLevel: number }
  | { color: "red"; label: "not_connected" | "unpaired" | "ipad_offline" }
  | { color: "grey"; label: "unknown" };

export type ReaderLive = { online: boolean; batteryLevel: number | null; connectionType?: string | null; lastActivity?: string | null } | null;

export type SoloContext = {
  /** The chosen Solo is no longer in SumUp's paired list. */
  unpaired?: boolean;
  /** The iPad itself has no internet (browser offline, or the request did not reach the server). */
  ipadOffline?: boolean;
  /** The previous reading was low: stays low until LOW_BATTERY_CLEAR_PERCENT. */
  wasLow?: boolean;
  now?: number;
};

export const isLowBattery = (level: number | null | undefined, wasLow = false): boolean =>
  level != null && (level <= LOW_BATTERY_PERCENT || (wasLow && level < LOW_BATTERY_CLEAR_PERCENT));

export function isSilent(lastActivity: string | null | undefined, now = Date.now()): boolean {
  if (!lastActivity) return false;
  const t = Date.parse(lastActivity);
  return Number.isFinite(t) && now - t > STALE_ACTIVITY_MS;
}

/** last_activity known and within STALE_ACTIVITY_MS: the Solo demonstrably reported recently. */
export function isRecent(lastActivity: string | null | undefined, now = Date.now()): boolean {
  if (!lastActivity) return false;
  const t = Date.parse(lastActivity);
  return Number.isFinite(t) && now - t <= STALE_ACTIVITY_MS;
}

/**
 * When a reading was taken, in Amsterdam time: "09:26" today, "29-12 09:26" on another day. Shown with
 * every battery level, also a recent one. Null only when SumUp gave no (valid) time.
 */
export function readingTime(lastActivity: string | null | undefined, now = Date.now()): string | null {
  if (!lastActivity || !Number.isFinite(Date.parse(lastActivity))) return null;
  const parts = (t: number) => {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Amsterdam", hourCycle: "h23", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(t));
    const get = (type: string) => p.find((x) => x.type === type)?.value ?? "";
    return { day: `${get("day")}-${get("month")}`, time: `${get("hour")}:${get("minute")}` };
  };
  const at = parts(Date.parse(lastActivity));
  return at.day === parts(now).day ? at.time : `${at.day} ${at.time}`;
}

/**
 * - no Solo chosen, or SumUp says OFFLINE: red "Niet verbonden"
 * - the chosen Solo is no longer paired: red "Niet meer gekoppeld"
 * - the iPad has no internet: red "iPad heeft geen internet" (never blamed on the Solo)
 * - online, a RECENT reading with a low battery (hysteresis 20/25): orange "Batterij bijna leeg"
 * - online otherwise, also with an old low reading: green "Verbonden" (screens show the reading's time
 *   and "Kijk op de Solo"; never an alarm on an old value)
 * - status call failed or no status (firmware below 3.3.39.0, demo): grey "Onbekend" (no alarm)
 */
export function soloLight(hasReader: boolean, live: ReaderLive | undefined, failed: boolean, ctx: SoloContext = {}): SoloLight {
  if (!hasReader) return { color: "red", label: "not_connected" };
  if (ctx.ipadOffline) return { color: "red", label: "ipad_offline" };
  if (failed) return { color: "grey", label: "unknown" };
  if (ctx.unpaired) return { color: "red", label: "unpaired" };
  if (!live) return { color: "grey", label: "unknown" };
  if (!live.online) return { color: "red", label: "not_connected" };
  if (isRecent(live.lastActivity, ctx.now) && isLowBattery(live.batteryLevel, ctx.wasLow))
    return { color: "orange", label: "battery_low", batteryLevel: live.batteryLevel as number };
  return { color: "green", label: "connected" };
}

type L = (nl: string, en: string) => string;

/** The words next to the light. `null` = still checking. */
export function soloLabel(light: SoloLight | null, L: L): string {
  switch (light?.label) {
    case "connected":
      return L("Verbonden", "Connected");
    case "battery_low":
      return L("Batterij bijna leeg", "Battery low");
    case "not_connected":
      return L("Niet verbonden", "Not connected");
    case "unpaired":
      return L("Niet meer gekoppeld", "No longer paired");
    case "ipad_offline":
      return L("iPad heeft geen internet", "iPad has no internet");
    case "unknown":
      return L("Onbekend", "Unknown");
    default:
      return L("Controleren…", "Checking…");
  }
}

/** Two short lines next to the rail lamp (problem, fix), for orange and red only. Neutral: guests read along. */
export function soloAlert(light: SoloLight | null, hasReader: boolean, L: L): [string, string] | null {
  if (!light || (light.color !== "red" && light.color !== "orange")) return null;
  switch (light.label) {
    case "battery_low":
      return [L("Solo bijna leeg", "Solo battery low"), L("Zet hem aan de lader", "Put it on the charger")];
    case "ipad_offline":
      return [L("iPad heeft geen internet", "iPad has no internet"), L("Controleer de wifi", "Check the wifi")];
    case "unpaired":
      return [L("Solo niet meer gekoppeld", "Solo no longer paired"), L("Tik om te kiezen", "Tap to choose")];
    default:
      return hasReader ? [L("Solo niet verbonden", "Solo not connected"), L("Tik voor hulp", "Tap for help")] : [L("SumUp is niet gekozen", "SumUp is not chosen"), L("Tik om te kiezen", "Tap to choose")];
  }
}

/** Mobile data per SumUp's connection_type values (lte, umts, edge, gprs). */
const MOBILE = new Set(["lte", "umts", "edge", "gprs"]);

export type SoloProblem = Exclude<SoloLabel, "connected">;

/**
 * Short steps for a Solo that is not green, most likely cause first, one line each.
 * `live` is the last status SumUp kept: its battery level only moves the charging step first and its
 * connection type only picks the wifi or mobile tip; neither is stated as fact.
 */
export function soloSteps(problem: SoloProblem, live: ReaderLive | undefined, L: L): string[] {
  if (problem === "battery_low")
    return [
      // "Betalen kan nog" only when the Solo is demonstrably alive: a recent last_activity.
      isRecent(live?.lastActivity)
        ? L("Zet de Solo in de houder of aan de lader. Betalen kan nog.", "Put the Solo in its holder or on the charger. Payments still work.")
        : L("Zet de Solo in de houder of aan de lader.", "Put the Solo in its holder or on the charger."),
      L("Staat hij al aan de lader? Laat hem daar; het lampje gaat uit boven 25%.", "Already charging? Leave it there; the light goes out above 25%."),
    ];
  if (problem === "unpaired")
    return [L("Deze Solo is niet meer gekoppeld aan de app.", "This Solo is no longer paired with the app."), L("Kies een andere Solo of koppel hem opnieuw.", "Choose another Solo or pair it again.")];
  if (problem === "ipad_offline")
    return [
      L("De iPad heeft geen internet. Dit ligt niet aan de Solo.", "The iPad has no internet. This is not the Solo."),
      L("Open Instellingen op de iPad › Wi-Fi en kies de Beurs-wifi.", "Open the iPad's Settings › Wi-Fi and choose the Beurs wifi."),
      L("Tik daarna Opnieuw controleren.", "Then tap Check again."),
    ];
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
  return [...first, network, L("Nog niet? Zet de Solo uit en weer aan.", "Still not? Switch the Solo off and on again."), L("Nog niet? Meld het de manager.", "Still not? Tell the manager.")];
}

/**
 * Rail alarm (Rik, 2026-12-30): blinks only after two bad readings in a row (red or orange) and goes
 * out on the first good one. Grey never alarms. No Solo chosen is known without a reading: at once.
 */
export function nextAlarm(prevBadCount: number, light: SoloLight, hasReader: boolean): { badCount: number; alarm: "red" | "orange" | null } {
  const bad = light.color === "red" || light.color === "orange";
  if (!bad) return { badCount: 0, alarm: null };
  const badCount = prevBadCount + 1;
  if (!hasReader) return { badCount, alarm: "red" };
  return { badCount, alarm: badCount >= 2 ? (light.color as "red" | "orange") : null };
}
