import "server-only";
import { findHost } from "@/lib/hosts";
import { bookingByRef } from "@/lib/guests";
import type { BookingInfo } from "@/lib/players";

/** Most players one request may add (the rooms take far fewer; the price check sets the real max). */
export const MAX_ADD_PLAYERS = 20;

export type PlayersGuard =
  | { ok: true; booking: BookingInfo; add: number; hostId: string }
  | { ok: false; status: number; error: "bad_request" | "unknown_host" | "unknown_booking" | "hosts_unavailable" | "bookings_unavailable" };

/**
 * Players quote/commit only work on a booking from today's list and for a known host
 * (security review 2026-12-15): never read, touch or price any other Quinbook order.
 */
export async function guardPlayers(
  body: { hostId?: unknown; bookingRef?: unknown; add?: unknown },
  deps: { findHost: typeof findHost; bookingByRef: typeof bookingByRef } = { findHost, bookingByRef },
): Promise<PlayersGuard> {
  const add = Number(body.add);
  const ref = typeof body.bookingRef === "string" ? body.bookingRef : "";
  if (!ref || !Number.isInteger(add) || add < 1 || add > MAX_ADD_PLAYERS) return { ok: false, status: 400, error: "bad_request" };
  let host;
  try {
    host = await deps.findHost(body.hostId);
  } catch {
    return { ok: false, status: 503, error: "hosts_unavailable" };
  }
  if (!host) return { ok: false, status: 403, error: "unknown_host" };
  let booking;
  try {
    booking = await deps.bookingByRef(ref);
  } catch {
    return { ok: false, status: 503, error: "bookings_unavailable" };
  }
  if (!booking) return { ok: false, status: 404, error: "unknown_booking" };
  return { ok: true, booking, add, hostId: host.id };
}
