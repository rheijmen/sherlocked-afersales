import type { RoomPriceRow } from "@/lib/catalogue/types";

// Players: add players to an existing booking. The guest pays the difference between the
// room price for the new and the current player count, from the same room price table as
// the "room prices" modal (weekday or all-days column by booking date). Pure, shared.

/** What the tablet may know about a booking: no full email. */
export type BookingInfo = {
  ref: string;
  room: string;
  start: string; // ISO
  when: "done" | "next";
  shortName: string;
  maskedEmail: string;
  players: number;
  /** Booking falls in the all-days (weekend) price column. */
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

export function maxPlayers(rows: RoomPriceRow[], room: string): number | null {
  const ns = rows.filter((r) => r.room === room).map((r) => Number(r.players.split("-").pop()));
  return ns.length ? Math.max(...ns) : null;
}

export type PlayersQuote =
  | { ok: true; currentCents: number; newCents: number; diffCents: number; max: number }
  | { ok: false; reason: "no_price" | "over_max" | "invalid_add"; max: number | null };

export function quotePlayers(rows: RoomPriceRow[], b: Pick<BookingInfo, "room" | "players" | "weekend">, add: number): PlayersQuote {
  const max = maxPlayers(rows, b.room);
  if (!Number.isInteger(add) || add < 1) return { ok: false, reason: "invalid_add", max };
  if (max === null) return { ok: false, reason: "no_price", max };
  if (b.players + add > max) return { ok: false, reason: "over_max", max };
  const cur = roomPrice(rows, b.room, b.players, b.weekend);
  const next = roomPrice(rows, b.room, b.players + add, b.weekend);
  if (cur === null || next === null) return { ok: false, reason: "no_price", max };
  return { ok: true, currentCents: cur, newCents: next, diffCents: next - cur, max };
}
