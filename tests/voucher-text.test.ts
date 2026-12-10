import { describe, expect, it } from "vitest";
import { TEXT } from "@/lib/i18n";

// Rik, 2026-12-10: a voucher keeps its remaining balance after partial use (Quinbook 926D7IS1).
describe("voucher texts: remaining balance stays", () => {
  const flat = (o: unknown): string => (typeof o === "string" ? o : typeof o === "function" ? String((o as (...a: unknown[]) => string)("EUR 100", 3)) : Array.isArray(o) ? o.map(flat).join(" ") : typeof o === "object" && o ? Object.values(o).map(flat).join(" ") : "");
  it.each(["nl", "en"] as const)("%s has no single-use wording and states the balance rule", (lang) => {
    const all = flat(TEXT[lang]);
    expect(all).not.toMatch(/single use|one use|één keer|eenmalig|restant vervalt|rest expires|remaining credit expires/i);
    expect(all).toMatch(lang === "en" ? /Remaining balance stays on the voucher until it expires\. Not refundable in cash\./ : /restant blijft op de voucher/i);
  });
});
