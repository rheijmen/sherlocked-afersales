import { assertDate } from './dates.ts';
import type { CategoryId, CommissionRule, SaleLine } from './types.ts';

/** Round half away from zero, so a refund mirrors the sale exactly. */
export function roundHalfAwayFromZero(x: number): number {
  return Math.sign(x) * Math.round(Math.abs(x));
}

/**
 * The rule in force for a category on a given Amsterdam day: the rule with the latest
 * validFrom <= date; on equal validFrom the latest createdAt wins (a same-day correction).
 * Returns null if the category has no rule yet (= no commission).
 */
export function ruleFor(
  rules: readonly CommissionRule[],
  categoryId: CategoryId,
  date: string,
): CommissionRule | null {
  let best: CommissionRule | null = null;
  for (const r of rules) {
    if (r.categoryId !== categoryId || r.validFrom > date) continue;
    if (
      best === null ||
      r.validFrom > best.validFrom ||
      (r.validFrom === best.validFrom && r.createdAt > best.createdAt)
    ) {
      best = r;
    }
  }
  return best;
}

/** Rules in force on a date, one per category that has any rule. For the Settings screen. */
export function currentRules(rules: readonly CommissionRule[], date: string): CommissionRule[] {
  const categories = [...new Set(rules.map((r) => r.categoryId))].sort();
  return categories
    .map((c) => ruleFor(rules, c, date))
    .filter((r): r is CommissionRule => r !== null);
}

/** Full change history, newest first, optionally for one category. For the Settings screen. */
export function ruleHistory(rules: readonly CommissionRule[], categoryId?: CategoryId): CommissionRule[] {
  return rules
    .filter((r) => categoryId === undefined || r.categoryId === categoryId)
    .slice()
    .sort((a, b) =>
      a.validFrom === b.validFrom ? b.createdAt.localeCompare(a.createdAt) : b.validFrom.localeCompare(a.validFrom),
    );
}

/** Price basis in cents for `quantity` units of a line, incl. or excl. VAT. Not rounded. */
function priceBasis(line: SaleLine, quantity: number, basis: 'gross' | 'net'): number {
  const gross = line.unitPricePaidCents * quantity;
  return basis === 'gross' ? gross : (gross * 10000) / (10000 + line.vatRateBps);
}

/**
 * Commission in cents for `quantity` units of a line under a rule.
 * amount:  value per unit x quantity.
 * percent: value (bps) of the price basis, rounded to whole cents per line.
 */
export function commissionFor(rule: CommissionRule | null, line: SaleLine, quantity = line.quantity): number {
  if (rule === null) return 0;
  if (rule.type === 'amount') return rule.value * quantity;
  const base = priceBasis(line, quantity, rule.basis ?? 'gross');
  return roundHalfAwayFromZero((base * rule.value) / 10000);
}

export interface RuleValidationOptions {
  /** Today's Amsterdam date. New rules may not start before it unless allowBackdate. */
  today: string;
  /** Explicit override for corrections; the UI should require a reason. */
  allowBackdate?: boolean;
  /** Known categories; if given, the rule's category must be one of them. */
  categories?: readonly CategoryId[];
}

/** Validate a new rule from the Settings screen. Returns a list of problems (empty = valid). */
export function validateRule(
  rule: CommissionRule,
  existing: readonly CommissionRule[],
  opts: RuleValidationOptions,
): string[] {
  const errors: string[] = [];
  try {
    assertDate(rule.validFrom, 'validFrom');
  } catch (e) {
    errors.push((e as Error).message);
  }
  if (rule.type !== 'amount' && rule.type !== 'percent') errors.push(`Unknown type: ${String(rule.type)}`);
  if (!Number.isInteger(rule.value) || rule.value < 0) {
    errors.push('Value must be a whole, non-negative number (cents for amount, basis points for percent)');
  }
  if (rule.type === 'percent' && rule.value > 10000) errors.push('Percent may not exceed 100%');
  if (rule.type === 'amount' && rule.basis !== undefined) errors.push('Basis applies to percent rules only');
  if (opts.categories && !opts.categories.includes(rule.categoryId)) {
    errors.push(`Unknown category: ${rule.categoryId}`);
  }
  if (!opts.allowBackdate && rule.validFrom < opts.today) {
    errors.push('validFrom lies in the past: this would change commission on sales already made');
  }
  if (existing.some((r) => r.ruleId === rule.ruleId)) errors.push(`Duplicate ruleId: ${rule.ruleId}`);
  if (!rule.createdBy) errors.push('createdBy is required');
  return errors;
}
