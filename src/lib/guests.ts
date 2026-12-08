import "server-only";
import { serverEnv } from "@/lib/env";
import { DEMO_GUESTS } from "@/lib/catalogue/demo";
import { maskEmail, shortName } from "@/lib/format";
import type { GuestDirectory } from "@/lib/order/types";

// Guests for the recipient picker: who just finished or is about to play.
// The tablet only ever gets a short name and a masked email plus an opaque ref;
// the full email stays on the server and is resolved when the sale starts.
//
// Live: NOT implemented. Reading who plays now from Quinbook (slots/bookings) was
// proven in August 2026 for the cross-sell design, but needs LIST-BOOKINGS and real
// guest data, which must not show in the UI without Rik's OK. Quinbook stream.

export type GuestButton = {
  ref: string;
  shortName: string;
  maskedEmail: string;
  room: string;
  start: string; // ISO
  when: "done" | "next";
};

export function demoGuestButtons(now = new Date()): GuestButton[] {
  return DEMO_GUESTS.map((g, i) => {
    const d = new Date(now);
    d.setMinutes(Math.round((d.getMinutes() + g.startOffsetMin) / 15) * 15, 0, 0);
    return { ref: `demo-${i}`, shortName: shortName(g.name), maskedEmail: maskEmail(g.email), room: g.room, start: d.toISOString(), when: g.when };
  });
}

export async function guestButtons(): Promise<GuestButton[] | null> {
  if (serverEnv().dataMode === "demo") return demoGuestButtons();
  return null; // live: not implemented
}

export const guestDirectory: GuestDirectory = {
  async emailFor(ref: string) {
    if (serverEnv().dataMode !== "demo") return null;
    const m = ref.match(/^demo-(\d+)$/);
    return m ? (DEMO_GUESTS[Number(m[1])]?.email ?? null) : null;
  },
};
