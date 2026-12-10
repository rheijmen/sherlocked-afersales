// Amount helpers and guards. All amounts are integer minor units (cents).

import type { MinorUnits } from "./types";

/**
 * SumUp declines card payments below EUR 1.00. Proven on the Solo on
 * 2026-12-08: EUR 0.85 declined twice (tx TAAA7XGERLQ, TAAA7XGE349),
 * EUR 1.00 succeeded (tx TAAA7XHNZ2F). SumUp docs mention "minimum
 * transaction amount is 1 EUR" for online plugins.
 */
export const MIN_CARD_AMOUNT_MINOR: MinorUnits = 100;

export class AmountError extends Error {
  constructor(
    message: string,
    readonly code: "NOT_INTEGER" | "BELOW_MINIMUM" | "ABOVE_MAXIMUM" | "INVALID_FORMAT",
  ) {
    super(message);
    this.name = "AmountError";
  }
}

/**
 * Converts a decimal string ("106.25", "85", "1.5") to minor units without
 * floating point. Rejects more than 2 decimals and anything non-numeric.
 */
export function toMinorUnits(amount: string | number): MinorUnits {
  const s = typeof amount === "number" ? amount.toFixed(2) : amount.trim();
  const m = /^(\d+)(?:[.,](\d{1,2}))?$/.exec(s);
  if (!m) throw new AmountError(`Invalid amount "${s}"`, "INVALID_FORMAT");
  const whole = Number(m[1]);
  const frac = Number((m[2] ?? "").padEnd(2, "0"));
  return whole * 100 + frac;
}

export function formatEur(minor: MinorUnits): string {
  return `EUR ${(minor / 100).toFixed(2)}`;
}

/**
 * Throws unless the amount can be charged on the Solo.
 * maxMinor is a safety cap (typos, and the phase-1 rule "no live payments
 * other than EUR 1 tests without Rik's OK": default cap is EUR 1.00).
 */
export function assertChargeable(amountMinor: MinorUnits, maxMinor: MinorUnits): void {
  if (!Number.isInteger(amountMinor)) {
    throw new AmountError(`Amount must be integer minor units, got ${amountMinor}`, "NOT_INTEGER");
  }
  if (amountMinor < MIN_CARD_AMOUNT_MINOR) {
    throw new AmountError(
      `${formatEur(amountMinor)} is below the card minimum of ${formatEur(MIN_CARD_AMOUNT_MINOR)}`,
      "BELOW_MINIMUM",
    );
  }
  if (amountMinor > maxMinor) {
    throw new AmountError(
      `${formatEur(amountMinor)} is above the configured cap of ${formatEur(maxMinor)}`,
      "ABOVE_MAXIMUM",
    );
  }
}
