import { playersNowGraceMinutes } from "@/config/app";
import "server-only";
import { serverEnv } from "@/lib/env";
import { DEMO_GUESTS } from "@/lib/catalogue/demo";
import { maskEmail, shortName } from "@/lib/format";
import type { GuestDirectory } from "@/lib/order/types";
import { weekendFromSkuName, type BookingInfo } from "@/lib/players";
import { customerForRef, emailForRef, playersWhenOf, todaysBookingByEmail, todaysBookings, todaysBookingsSWR, whenOf, type LiveBooking } from "@/lib/quinbook/bookings";

// Bookings around now: who just finished or is about to play. Used by the voucher recipient
// picker and by the Players flow. The tablet only gets a short name, a masked email and an
// opaque ref; the full email stays on the server and is resolved when the sale starts.
//
// Live (2026-12-10): today's bookings from Quinbook (src/lib/quinbook/bookings.ts), read-only.
// Real guest data: the routes only answer when the request passed the access check (see
// src/lib/guest-access.ts). Adding players is booked by the live booker behind PLAYERS_ENABLED
// (src/lib/quinbook/players.ts commitAddPlayers).

export type GuestButton = Omit<BookingInfo, "weekend">;

// sameDay: today's bookings (all rooms); needed for the Players "until the next group" rule.
const toInfo = (b: LiveBooking, sameDay: LiveBooking[], now = new Date()): BookingInfo => ({
  ref: b.ref,
  room: b.room,
  start: b.start,
  when: whenOf(b, now),
  playersWhen: playersWhenOf(b, sameDay, now, playersNowGraceMinutes()),
  shortName: b.shortName,
  maskedEmail: b.maskedEmail,
  players: b.players,
  weekend: b.weekend,
});

export function demoBookings(now = new Date()): BookingInfo[] {
  return DEMO_GUESTS.map((g, i) => {
    const d = new Date(now);
    d.setMinutes(Math.round((d.getMinutes() + g.startOffsetMin) / 15) * 15, 0, 0);
    return {
      ref: `demo-${i}`,
      shortName: shortName(g.name),
      maskedEmail: maskEmail(g.email),
      room: g.room,
      start: d.toISOString(),
      when: g.when,
      playersWhen: g.when,
      players: g.players,
      // From the booking's sku, like live: GET /v2/order -> orderItems[].skuName.
      weekend: weekendFromSkuName(g.skuName),
    };
  });
}

export async function bookings(): Promise<BookingInfo[] | null> {
  if (serverEnv().dataMode === "demo") return demoBookings();
  const list = await todaysBookings();
  return list.map((b) => toInfo(b, list));
}

export async function bookingByRef(ref: string): Promise<BookingInfo | null> {
  return (await bookings())?.find((b) => b.ref === ref) ?? null;
}

/** Players flow, "Ander e-mailadres": today's booking for this email. Returns the masked booking only. */
export async function bookingByEmail(email: string): Promise<BookingInfo | null> {
  if (serverEnv().dataMode !== "demo") {
    const b = await todaysBookingByEmail(email);
    return b ? toInfo(b, await todaysBookings()) : null;
  }
  const i = DEMO_GUESTS.findIndex((g) => g.email.toLowerCase() === email.trim().toLowerCase());
  return i < 0 ? null : (demoBookings()[i] ?? null);
}

export async function guestButtons(background?: (work: () => Promise<unknown>) => void): Promise<{ guests: GuestButton[]; source: string } | null> {
  if (serverEnv().dataMode === "demo") return { guests: demoBookings().map(({ weekend: _w, ...g }) => g), source: "demo" };
  const now = new Date();
  const { list, source } = await todaysBookingsSWR(now, background);
  return { guests: list.map((b) => { const { weekend: _w, ...g } = toInfo(b, list, now); return g; }), source };
}

export const guestDirectory: GuestDirectory = {
  async emailFor(ref: string) {
    if (serverEnv().dataMode !== "demo") return /^qb-/.test(ref) ? emailForRef(ref) : null;
    const m = ref.match(/^demo-(\d+)$/);
    return m ? (DEMO_GUESTS[Number(m[1])]?.email ?? null) : null;
  },
  // Live only: the booker's Quinbook customer (demo guests have none, demo never books in Quinbook).
  async customerFor(ref: string) {
    if (serverEnv().dataMode === "demo" || !/^qb-/.test(ref)) return null;
    return customerForRef(ref);
  },
};
