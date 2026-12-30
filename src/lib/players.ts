import type { RoomPriceRow } from "@/lib/catalogue/types";

// Players: add players to an existing booking. The guest pays the difference between the
// room price for the new and the current player count. Pure, shared.
//
// Price column: taken from the booking's own Quinbook sku (orderItems[].skuName "Weekdays",
// "Weekends" or "Holidays"; quinbook stream 2026-12-08), never derived from the weekday.
// Demo and the tablet preview use the room price table. Once the live route exists, Quinbook's
// cart calculate (to-cart, PATCH quantity, calculate) is the final price and the server quote
// compares against that (docs/streams/quinbook.md, "Add players to an existing booking").

/** What the tablet may know about a booking: no full email. */
export type BookingInfo = {
  ref: string;
  room: string;
  start: string; // ISO
  /** Played, playing now, or still to start (relative to now). Used by the voucher picker. */
  when: "done" | "now" | "next";
  /** The same for the Players flow, where "now" lasts PLAYERS_NOW_GRACE_MINUTES after the end. */
  playersWhen?: "done" | "now" | "next";
  shortName: string;
  maskedEmail: string;
  players: number;
  /** Booking's sku is Weekends or Holidays: use the all-days price column. From the sku, not the date. */
  weekend: boolean;
};

function rowFor(rows: RoomPriceRow[], room: string, players: number): RoomPriceRow | null {
  return (
    rows.find((r) => {
      if (r.room !== room) return false;
      const [lo, hi] = r.players.split("-").map(Number);
      return hi ? players >= lo && players <= hi : players === lo;
    }) ?? null
  );
}

export function roomPrice(rows: RoomPriceRow[], room: string, players: number, weekend: boolean): number | null {
  const r = rowFor(rows, room, players);
  if (!r) return null;
  return weekend ? (r.allDaysCents ?? null) : (r.weekdaysCents ?? r.allDaysCents ?? null);
}

/**
 * Sherlocked player-count policy per room (same as the booking portal's room-policy.ts,
 * Rik 2026-05-10 / 2026-12-08). Wins over Quinbook's technical ticket-pool bounds.
 * Sherlock's Brain Fog has no override: it falls back to Quinbook's bounds (or no price).
 */
export const ROOM_BOUNDS: Record<string, { min: number; max: number }> = {
  "The Architect": { min: 2, max: 6 },
  "The Vault": { min: 4, max: 7 },
  "The Alchemist": { min: 4, max: 6 },
};

export function resolveRoomBounds(room: string, quinbook?: { min?: number | null; max?: number | null }): { min: number; max: number } | null {
  const policy = ROOM_BOUNDS[room];
  if (policy) return policy;
  if (typeof quinbook?.min === "number" && typeof quinbook?.max === "number") return { min: quinbook.min, max: quinbook.max };
  return null;
}

/** Highest player count for a room: the policy max, else the largest row in the price table. */
export function maxPlayers(rows: RoomPriceRow[], room: string): number | null {
  const bounds = resolveRoomBounds(room);
  if (bounds) return bounds.max;
  const ns = rows.filter((r) => r.room === room).map((r) => Number(r.players.split("-").pop()));
  return ns.length ? Math.max(...ns) : null;
}

/**
 * What the guest pays for added players: new total minus what was already paid, floored at 0.
 * The floor guards Quinbook's discount-bleed bug (a booking with a custom price can calculate a
 * negative new total; see the booking portal's quinbook skill, Known issue 1).
 */
export function playersDelta(newTotalCents: number, paidCents: number): number {
  return Math.max(0, Math.round(newTotalCents - paidCents));
}

export type PlayersQuote =
  | { ok: true; currentCents: number; newCents: number; diffCents: number; max: number }
  | { ok: false; reason: "no_price" | "over_max" | "invalid_add" | "multi_item" | "unavailable" | "blocked"; max: number | null; message?: string };

/**
 * Preview from the room price table (demo, and the tablet before the live route exists).
 * Live, the server asks Quinbook instead (src/lib/quinbook/players.ts): cart calculate is the final price.
 */
export function quotePlayers(rows: RoomPriceRow[], b: Pick<BookingInfo, "room" | "players" | "weekend">, add: number): PlayersQuote {
  const max = maxPlayers(rows, b.room);
  if (!Number.isInteger(add) || add < 1) return { ok: false, reason: "invalid_add", max };
  if (max === null) return { ok: false, reason: "no_price", max };
  if (b.players + add > max) return { ok: false, reason: "over_max", max };
  const cur = roomPrice(rows, b.room, b.players, b.weekend);
  const next = roomPrice(rows, b.room, b.players + add, b.weekend);
  if (cur === null || next === null) return { ok: false, reason: "no_price", max };
  return { ok: true, currentCents: cur, newCents: next, diffCents: playersDelta(next, cur), max };
}

/** Quinbook order item skuName -> price column. "Weekends" and "Holidays" use the all-days column. */
export function weekendFromSkuName(skuName: string | null | undefined): boolean {
  return /weekend|holiday/i.test(skuName ?? "");
}
