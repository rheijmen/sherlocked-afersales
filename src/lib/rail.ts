// When the side rail (categories, cart, host menu) is locked.
// - "pay": a card payment is running on the Solo. Leaving it would stop polling without a cancel
//   (security/e2e review 2026-12-15, High); the only way out is Cancel on the pay screen.
// - "done": after a completed sale the only way on is "Klaar, uitloggen" (Rik: log out after every sale).
export function railLocked(step: string | null): boolean {
  return step === "pay" || step === "done";
}
