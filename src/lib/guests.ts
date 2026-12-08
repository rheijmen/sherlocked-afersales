import "server-only";
import { serverEnv } from "@/lib/env";
import { DEMO_GUESTS } from "@/lib/catalogue/demo";
import { maskEmail, shortName } from "@/lib/format";
import type { GuestDirectory } from "@/lib/order/types";
import type { BookingInfo } from "@/lib/players";

// Bookings around now: who just finished or is about to play. Used by the voucher recipient
// picker and by the Players flow. The tablet only gets a short name, a masked email and an
// opaque ref; the full email stays on the server and is resolved when the sale starts.
//
// Live: NOT implemented (mocked). Reading today's bookings from Quinbook was proven in
// August 2026 for the cross-sell design, but needs LIST-BOOKINGS and real guest data, which
// must not show in the UI without Rik's OK. Updating the player count on a booking is being
// researched by the quinbook stream.

export type GuestButton = Omit<BookingInfo, "players" | "weekend">;

export function demoBookings(now = new Date()): BookingInfo[] {
  return DEMO_GUESTS.map((g, i) => {
    const d = new Date(now);
    d.setMinutes(Math.round((d.getMinutes() + g.startOffsetMin) / 15) * 15, 0, 0);
    const day = d.getDay();
    return {
      ref: `demo-${i}`,
      shortName: shortName(g.name),
      maskedEmail: maskEmail(g.email),
      room: g.room,
      start: d.toISOString(),
      when: g.when,
      players: g.players,
      // Open question: is Friday evening "weekend" in Quinbook pricing? Sat/Sun for now.
      weekend: day === 0 || day === 6,
    };
  });
}

export async function bookings(): Promise<BookingInfo[] | null> {
  if (serverEnv().dataMode === "demo") return demoBookings();
  return null; // live: not implemented
}

export async function bookingByRef(ref: string): Promise<BookingInfo | null> {
  return (await bookings())?.find((b) => b.ref === ref) ?? null;
}

/** Players flow, "Ander e-mailadres": today's booking for this email. Returns the masked booking only. */
export async function bookingByEmail(email: string): Promise<BookingInfo | null> {
  if (serverEnv().dataMode !== "demo") return null;
  const i = DEMO_GUESTS.findIndex((g) => g.email.toLowerCase() === email.trim().toLowerCase());
  return i < 0 ? null : (demoBookings()[i] ?? null);
}

export async function guestButtons(): Promise<GuestButton[] | null> {
  const list = await bookings();
  return list ? list.map(({ players: _p, weekend: _w, ...g }) => g) : null;
}

export const guestDirectory: GuestDirectory = {
  async emailFor(ref: string) {
    if (serverEnv().dataMode !== "demo") return null;
    const m = ref.match(/^demo-(\d+)$/);
    return m ? (DEMO_GUESTS[Number(m[1])]?.email ?? null) : null;
  },
};
