// Shared formatting helpers (browser and server).

/** 8500 -> "€ 85,00" (nl) or "€85.00" (en). */
export function eur(cents: number, lang: "nl" | "en" = "nl"): string {
  const v = (cents / 100).toFixed(2);
  return lang === "nl" ? `€ ${v.replace(".", ",")}` : `€${v}`;
}

/** Whole euros without decimals when possible: 10000 -> "€100", 11818 -> "€118,18". */
export function eurShort(cents: number, lang: "nl" | "en" = "nl"): string {
  if (cents % 100 === 0) return `€${cents / 100}`;
  return eur(cents, lang).replace("€ ", "€");
}

/** "sanne.vermeulen@gmail.com" -> "sa***********en@gmail.com". Shows enough for the guest to recognise it. */
export function maskEmail(email: string): string {
  const [user, domain] = email.split("@");
  if (!domain) return "***";
  if (user.length <= 4) return `${user[0]}***@${domain}`;
  return `${user.slice(0, 2)}${"*".repeat(Math.max(3, user.length - 4))}${user.slice(-2)}@${domain}`;
}

/** "Sanne Vermeulen" -> "Sanne V." */
export function shortName(name: string): string {
  const w = name.trim().split(/\s+/);
  return w.length > 1 ? `${w[0]} ${w[w.length - 1][0]}.` : w[0];
}

/**
 * Product title on two lines (Rik, 2026-12-09): the first " - " is a line break and is not shown.
 * "Sweater Black - Embroidery Gold" -> ["Sweater Black", "Embroidery Gold"]. Text stays as in Quinbook.
 */
export function titleLines(name: string): [string, string | null] {
  const i = name.indexOf(" - ");
  return i < 0 ? [name, null] : [name.slice(0, i), name.slice(i + 3)];
}

/** Short label for narrow UI: the part after the last " | " ("Aftersales Shop | Alchemist" -> "Alchemist"). */
export function shortDeviceName(name: string): string {
  const i = name.lastIndexOf(" | ");
  return i < 0 ? name : name.slice(i + 3).trim() || name;
}

/**
 * Bookings of one room in one group, in the order a host needs them (Rik's bug, 2026-12-10: "Net
 * klaar" showed the first booking of the day): "done" newest first (the group that just came out),
 * "now" and "next" soonest first. The room tile shows the first one.
 */
export function bookingsFor<T extends { room: string; when: string; start: string }>(list: T[] | null | undefined, room: string | null, mode: string | null): T[] {
  const out = (list ?? []).filter((b) => b.room === room && b.when === mode);
  return out.sort((a, b) => (mode === "done" ? b.start.localeCompare(a.start) : a.start.localeCompare(b.start)));
}
