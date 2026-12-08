import "server-only";
import { serverEnv } from "@/lib/env";
import { DEMO_GUESTS } from "@/lib/catalogue/demo";
import { maskEmail, shortName } from "@/lib/format";
import type { GuestDirectory } from "@/lib/order/types";
import { weekendFromSkuName, type BookingInfo } from "@/lib/players";

// Bookings around now: who just finished or is about to play. Used by the voucher recipient
// picker and by the Players flow. The tablet only gets a short name, a masked email and an
// opaque ref; the full email stays on the server and is resolved when the sale starts.
//
// Live: NOT implemented (mocked). The quinbook stream found the read (2026-12-08):
//   GET /v2/order?iEvent={id}&dateField=serviceAt&dateFrom=today&dateTo=today
//   -> serviceAt, customer.emailAddress, orderItems[] { iSku, skuName (Weekdays/Weekends/Holidays),
//      quantity = players, eventName }; search by email with ?search=.
// It shows real guest data, so it stays off the tablet until Rik OKs it. Changing the player
// count (to-cart, PATCH quantity, checkout {iOrder}) is not proven; players lines are refused
// by the live booker until Rik OKs the TEST run.

export type GuestButton = Omit<BookingInfo, "players" | "weekend">;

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
      players: g.players,
      // From the booking's sku, like live: GET /v2/order -> orderItems[].skuName.
      weekend: weekendFromSkuName(g.skuName),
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
