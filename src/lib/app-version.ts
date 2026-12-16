// Self-update (Rik, 2026-12-16: "Ja, laat de app zelf verversen bij een nieuwe versie"). Pure helpers.
// The client knows its own build (NEXT_PUBLIC_BUILD_SHA, baked in at build time); GET /api/version
// tells the live one. Different -> reload with a hard refresh at the next safe moment, at most once
// per live build (a reload that still lands on an old bundle must not loop).

export const RELOADED_FOR_KEY = "aftersales:reloaded-for";
export const RESUME_KEY = "aftersales:resume";
/** A resume note older than this is ignored (the iPad was put away meanwhile). */
export const RESUME_MAX_AGE_MS = 10 * 60 * 1000;

const known = (b: string | null | undefined): b is string => !!b && b !== "dev";

/** Is a reload to the live build due? Never for local/dev builds, never twice for the same live build. */
export function shouldReload(client: string | null | undefined, live: string | null | undefined, reloadedFor: string | null | undefined): boolean {
  if (!known(client) || !known(live) || client === live) return false;
  return reloadedFor !== live;
}

/** What survives the reload: the logged-in host, and the cart when the reload interrupts a sale. */
export type ResumeNote = { hostId: string; cart?: unknown[]; at: number };

export function parseResume(raw: string | null, now: number): ResumeNote | null {
  if (!raw) return null;
  try {
    const r = JSON.parse(raw) as Partial<ResumeNote>;
    if (typeof r.hostId !== "string" || !r.hostId || typeof r.at !== "number") return null;
    if (now - r.at > RESUME_MAX_AGE_MS || r.at > now + 60_000) return null;
    return { hostId: r.hostId, cart: Array.isArray(r.cart) ? r.cart : undefined, at: r.at };
  } catch {
    return null;
  }
}
