// SUMUP_MAX_AMOUNT_CENTS: the safety cap per card payment, in cents (security review 2026-12-15).
// Unset or empty: EUR 1.00 (Rik's test rule). Anything that is not a whole number of cents is
// invalid: then nothing is charged at all (Number("1O0") was NaN, and NaN disabled the cap).

export const DEFAULT_CAP_CENTS = 100;

/** The cap in cents, or null when the value is invalid (refuse to charge). */
export function parseCapCents(raw: string | undefined): number | null {
  const v = (raw ?? "").trim();
  if (v === "") return DEFAULT_CAP_CENTS;
  if (!/^\d{1,9}$/.test(v)) return null;
  return Number(v);
}
