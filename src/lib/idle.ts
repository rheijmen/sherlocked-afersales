// Idle logout (Rik, 2026-12-11: "Ja uitloggen na elke verkoop, en 9 minuten"). Commission is tied to
// the logged-in host, so an unattended iPad must not keep a host logged in.
//
// Time is measured from the last touch as a wall-clock timestamp, not with one long setTimeout: iOS
// suspends timers while a home-screen app is in the background or the iPad sleeps. When the app comes
// back, the next check sees the real elapsed time and logs out at once if the limit has passed.

export const IDLE_DEFAULT_MINUTES = 9;
export const IDLE_WARN_SECONDS = 30;

/** Minutes from a setting/env value: whole minutes 1..120, else the default. */
export function idleMinutes(raw: unknown): number {
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 && n <= 120 ? n : IDLE_DEFAULT_MINUTES;
}

export type IdleState = { phase: "active" } | { phase: "warn"; secondsLeft: number } | { phase: "expired" };

/**
 * busy: a payment is on the Solo (or a test payment runs). Never warn or log out then; the caller keeps
 * moving lastActivity forward so the full idle time starts again afterwards.
 */
export function idleState(now: number, lastActivity: number, limitMs: number, busy: boolean, warnMs = IDLE_WARN_SECONDS * 1000): IdleState {
  if (busy) return { phase: "active" };
  const left = limitMs - (now - lastActivity);
  if (left <= 0) return { phase: "expired" };
  if (left <= warnMs) return { phase: "warn", secondsLeft: Math.ceil(left / 1000) };
  return { phase: "active" };
}
