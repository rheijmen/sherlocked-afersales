/**
 * What the tablet does with a sale that ended without payment (Rik, 2026-12-16). Pure.
 * - "cancelled": the host's Annuleer, or SumUp reporting the checkout cancelled -> back to the cart with a
 *   neutral line; never the failure screen, never counted as a decline.
 * - otherwise the failure screen; it mentions another card only when SumUp reported declines.
 */
export function failedOutcome(lastError: string | null, attempts: number, hostCancelling: boolean): { kind: "cancelled" } | { kind: "fail"; declines: number } {
  if (hostCancelling || lastError === "cancelled") return { kind: "cancelled" };
  return { kind: "fail", declines: lastError === "declined" ? Math.max(1, attempts) : 0 };
}
