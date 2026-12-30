// Tips (Rik, 2026-12-15). A tip is its own cart line ("Fooi"), at most one per cart, for the logged-in
// host. It is paid in the SAME SumUp checkout as the order, but it is never sent to Quinbook (not
// revenue, no VAT): the Quinbook order and its payment hold the order amount only. SumUp's own tip
// prompt on the reader stays off (tips:false). OS gets tip_cents per sale (column owned by OS).
// Behind TIPS_ENABLED (off by default) until OS has the column.
//
// The split, in cents:  chargeCents (SumUp) = orderCents (Quinbook) + tipCents (OS, per host).

import type { Host } from "@/config/app";
import type { CartLineInput, Quote, QuoteProblem, TipLineInput } from "./quote";

export const MIN_CARD_CENTS = 100; // SumUp declines card payments under EUR 1.00 (proven 2026-12-08)
/** Above this the tablet asks "Weet je het zeker?" before adding the tip. */
export const TIP_CONFIRM_CENTS = 10_000;
/** Hard server limit for one tip. */
export const TIP_MAX_CENTS = 50_000;

export type { TipLineInput } from "./quote";

export const isTipLine = (l: CartLineInput): l is TipLineInput => (l as { type?: string }).type === "tip";

/** Order lines (for the catalogue quote and Quinbook) and the tip lines, apart. */
export function splitTip(input: CartLineInput[]): { rest: CartLineInput[]; tips: TipLineInput[] } {
  const tips = input.filter(isTipLine);
  return { rest: input.filter((l) => !isTipLine(l)), tips };
}

/** A quote with the tip added to the total; tipCents says how much of totalCents is tip. */
export type TipQuote = Quote & { tipCents: number };

/**
 * Quote the order lines with the catalogue quote, then add the tip.
 * - tips off, the test host, more than one tip line, or an amount outside 1..TIP_MAX_CENTS: a problem
 *   on the "tip" line (the tablet drops it), nothing is charged for it.
 * - "empty" and "below_card_minimum" are decided on the total WITH the tip: a tip-only cart of EUR 1.00
 *   or more is a valid payment without a Quinbook order.
 */
export function quoteWithTip(input: CartLineInput[], quoteRest: (rest: CartLineInput[]) => Quote, opts: { enabled: boolean; host: Host | null }): TipQuote {
  const { rest, tips } = splitTip(input);
  const base: Quote = rest.length ? quoteRest(rest) : { ok: true, lines: [], totalCents: 0, hasVoucher: false, problems: [], errors: [], noPayment: false };
  const problems: QuoteProblem[] = [...base.problems];
  let tipCents = 0;
  if (tips.length) {
    const amount = tips[tips.length - 1].amountCents;
    if (!opts.enabled || opts.host?.test) problems.push({ key: "tip", reason: "not_allowed" });
    else if (tips.length > 1 || !Number.isInteger(amount) || amount < 1 || amount > TIP_MAX_CENTS) problems.push({ key: "tip", reason: "tip_invalid" });
    else tipCents = amount;
  }
  const totalCents = base.totalCents + tipCents;
  const noPayment = base.noPayment && tipCents === 0;
  const errors: Quote["errors"] = [];
  if (!rest.length && !tips.length) errors.push("empty");
  else if (!noPayment && totalCents < MIN_CARD_CENTS) errors.push("below_card_minimum");
  const restErrors = base.errors.filter((e) => e !== "empty" && e !== "below_card_minimum");
  return {
    ...base,
    totalCents,
    tipCents,
    problems,
    errors: [...restErrors, ...errors],
    noPayment,
    ok: problems.length === 0 && restErrors.length === 0 && errors.length === 0,
  };
}

/** What goes to Quinbook: the charged amount minus the tip. */
export const orderCentsOf = (sale: { totalCents: number; tipCents?: number }) => sale.totalCents - (sale.tipCents ?? 0);

/** "12,50", "12.50", "€ 12", "12" -> cents; null when it is not a plain euro amount with at most 2 decimals. */
export function parseEuroCents(input: string): number | null {
  const v = input.replace(/€|\s/g, "").replace(",", ".");
  if (!/^\d{1,6}(\.\d{1,2})?$/.test(v)) return null;
  const [eur, dec = ""] = v.split(".");
  return Number(eur) * 100 + Number(dec.padEnd(2, "0"));
}
