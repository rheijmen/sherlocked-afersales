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
