// Host help (Rik, 2026-12-15): pure helpers for the two live answers in the menu's Help.
// - Commission per category from OS aftersales_commission_rules (read-only): the latest rule with
//   valid_from <= today per category; no rule = no commission. Rule shape as OS writes it
//   (crm-portal src/lib/aftersales-model.ts): type "amount" (value in cents per item) or "percent"
//   (value in basis points, basis "gross" incl. VAT or "net" excl. VAT).
// - On Call from OS app_settings key 'cockpit_on_call': { text, captains{vault,architect,alchemist,
//   "brain-fog"}, updatedAt, updatedBy, cockpitVersion }. updatedBy (an email) is never passed on.

export const COMMISSION_CATEGORIES = ["players", "vouchers", "clothing", "shop", "specials", "free_amount"] as const;
export type CommissionCategory = (typeof COMMISSION_CATEGORIES)[number];

export type CommissionRuleRow = { category_id: unknown; type: unknown; value: unknown; basis?: unknown; valid_from: unknown };

/** What the host sees per category: null = no commission. */
export type CommissionLine = { category: CommissionCategory; rule: { type: "amount"; cents: number } | { type: "percent"; bps: number; basis: "gross" | "net" } | null };

const isoDate = (v: unknown): string | null => {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v.toISOString().slice(0, 10);
  return typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v) ? v.slice(0, 10) : null;
};

/** Latest rule per category with valid_from <= today (YYYY-MM-DD, Amsterdam). A value of 0 = no commission. */
export function commissionLines(rows: CommissionRuleRow[], today: string): CommissionLine[] {
  return COMMISSION_CATEGORIES.map((category) => {
    let best: { from: string; row: CommissionRuleRow } | null = null;
    for (const r of rows) {
      const from = isoDate(r.valid_from);
      if (r.category_id !== category || !from || from > today) continue;
      if (!best || from > best.from) best = { from, row: r };
    }
    const value = Number(best?.row.value);
    if (!best || !Number.isFinite(value) || value <= 0) return { category, rule: null };
    if (best.row.type === "amount") return { category, rule: { type: "amount", cents: Math.round(value) } };
    if (best.row.type === "percent") return { category, rule: { type: "percent", bps: Math.round(value), basis: best.row.basis === "net" ? "net" : "gross" } };
    return { category, rule: null };
  });
}

/** Only the categories that pay out (a live rule above EUR 0), in the fixed category order. */
export const paidCommission = (lines: CommissionLine[]) => lines.filter((l) => l.rule !== null);

const eurNl = (cents: number) => `€ ${(cents / 100).toFixed(2).replace(".", ",").replace(",00", "")}`;

/** "€ 10 per stuk", "5% van de prijs incl. btw", "geen" (and English). */
export function commissionText(line: CommissionLine, lang: "nl" | "en"): string {
  const r = line.rule;
  if (!r) return lang === "en" ? "none" : "geen";
  if (r.type === "amount") return lang === "en" ? `${eurNl(r.cents)} per item` : `${eurNl(r.cents)} per stuk`;
  const pct = String(r.bps / 100).replace(".", lang === "en" ? "." : ",");
  if (lang === "en") return `${pct}% of the price ${r.basis === "net" ? "excl." : "incl."} VAT`;
  return `${pct}% van de prijs ${r.basis === "net" ? "excl." : "incl."} btw`;
}

export const CAPTAIN_ROOMS = ["vault", "architect", "alchemist", "brain-fog"] as const;
export type OnCall = { text: string; captains: { room: (typeof CAPTAIN_ROOMS)[number]; name: string }[] };

/** The On Call setting as the host may see it, or null when there is none to show. Never updatedBy. */
export function parseOnCall(json: unknown): OnCall | null {
  const raw = typeof json === "string" ? safeJson(json) : json;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const text = typeof o.text === "string" ? o.text.trim() : "";
  const c = (o.captains && typeof o.captains === "object" ? o.captains : {}) as Record<string, unknown>;
  const captains = CAPTAIN_ROOMS.flatMap((room) => {
    const name = typeof c[room] === "string" ? (c[room] as string).trim() : "";
    return name ? [{ room, name: name.slice(0, 80) }] : [];
  });
  if (!text && !captains.length) return null;
  return { text: text.slice(0, 2000), captains };
}

function safeJson(s: string): unknown {
  try {
    return JSON.parse(s);
  } catch {
    return null;
  }
}

/** Text split into plain parts and phone numbers (for tel: links). Keeps newlines in the text parts. */
export function linkPhones(text: string): { kind: "text" | "tel"; value: string; href?: string }[] {
  const out: { kind: "text" | "tel"; value: string; href?: string }[] = [];
  const re = /\+?\d[\d \-()]{6,}\d/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    const digits = m[0].replace(/[^\d+]/g, "");
    if (digits.replace("+", "").length < 8) continue;
    if (m.index! > last) out.push({ kind: "text", value: text.slice(last, m.index) });
    out.push({ kind: "tel", value: m[0], href: `tel:${digits}` });
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push({ kind: "text", value: text.slice(last) });
  return out;
}
