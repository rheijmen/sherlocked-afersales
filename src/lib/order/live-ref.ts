/**
 * A live booking ref, parsed. Pure.
 *   "qb-<iOrder>-<roomIndex>-<startEpochMinutes>": today's bookings (src/lib/quinbook/bookings.ts);
 *      the room line is found by its slot start.
 *   "qb-<iOrder>-<iOrderItem>" / "qb-<iOrder>": the room line by id, or the only room line.
 */
export function parseLiveRef(ref: string): { iOrder: number; iOrderItem: number | null; startMinutes: number | null } | null {
  const four = ref.match(/^qb-(\d+)-(\d+)-(\d+)$/);
  if (four) return { iOrder: Number(four[1]), iOrderItem: null, startMinutes: Number(four[3]) };
  const m = ref.match(/^qb-(\d+)(?:-(\d+))?$/);
  return m ? { iOrder: Number(m[1]), iOrderItem: m[2] ? Number(m[2]) : null, startMinutes: null } : null;
}
