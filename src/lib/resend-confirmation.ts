import type { BookingInfo } from "@/lib/players";
import type { PlayersGuard } from "@/lib/order/players-guard";
import { parseLiveRef } from "@/lib/order/live-ref";

// "Verstuur mail opnieuw" in Players (Rik, 2026-12-30): Quinbook sends the booker its order confirmation
// again, with the "Manage my booking" link. Quinbook knows the address; this app never passes one.

/** One mail per booking per minute, so a double tap does not mail the guest twice (per server instance). */
export const RESEND_COOLDOWN_MS = 60_000;

export type ResendResult = { status: number; body: { ok: true; simulated?: true } | { ok: false; error: string } };

export type ResendDeps = {
  guard: (body: { hostId?: unknown; bookingRef?: unknown; add?: unknown }) => Promise<PlayersGuard>;
  demo: boolean;
  ordersEnabled: boolean;
  send: (iOrder: number) => Promise<{ success?: boolean } | null>;
  sentAt: Map<string, number>;
  now: () => number;
  log: (event: string, data: Record<string, unknown>) => void;
};

/** Only for a known host and a booking on today's list, like every Players write. */
export async function resendConfirmation(body: { hostId?: unknown; bookingRef?: unknown }, d: ResendDeps): Promise<ResendResult> {
  const fail = (status: number, error: string): ResendResult => ({ status, body: { ok: false, error } });
  const g = await d.guard({ hostId: body.hostId, bookingRef: body.bookingRef, add: 1 }); // add: not used here, only to pass the check
  if (!g.ok) return fail(g.status, g.error);
  const booking: BookingInfo = g.booking;
  if (!booking.maskedEmail) return fail(422, "no_email");
  const live = parseLiveRef(booking.ref);
  if (!d.demo && !live) return fail(404, "unknown_booking");
  if (!d.demo && !d.ordersEnabled) return fail(503, "orders_disabled");
  const key = live ? String(live.iOrder) : booking.ref; // two rooms on one order share one mail
  const last = d.sentAt.get(key);
  if (last !== undefined && d.now() - last < RESEND_COOLDOWN_MS) return fail(429, "just_sent");
  d.sentAt.set(key, d.now()); // before the call: a second tap while Quinbook answers is refused too
  if (d.demo) return { status: 200, body: { ok: true, simulated: true } };
  try {
    const r = await d.send(live!.iOrder);
    if (r?.success === false) throw new Error("success: false");
  } catch (e) {
    d.sentAt.delete(key);
    d.log("confirmation resend failed", { hostId: g.hostId, iOrder: live!.iOrder, status: (e as { status?: number }).status ?? null });
    return fail(502, "quinbook");
  }
  d.log("confirmation resent", { hostId: g.hostId, iOrder: live!.iOrder });
  return { status: 200, body: { ok: true } };
}
