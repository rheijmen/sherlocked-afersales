import type { Lang } from "@/lib/i18n";

/**
 * Per-host display preferences (Rik, 2026-12-10): language and light/dark, remembered per host.
 * v1 stores them on this tablet (localStorage), keyed by host id. Later the same two values are meant
 * to live in OS ("My Sherlocked", plan only) so they follow the host across tablets; this module is the
 * one seam to swap. Every read and write is guarded: private mode or cleared storage just gives defaults.
 */
export type Theme = "dark" | "light";
/** pricesIntroSeen: this host closed the one-time room prices and NL | EN introduction (Rik, 2026-12-30). */
export type HostPrefs = { lang: Lang; theme: Theme; pricesIntroSeen?: true };

export const DEFAULT_PREFS: HostPrefs = { lang: "nl", theme: "dark" };
const KEY = "aftersales.hostPrefs.v1";

type Store = Pick<Storage, "getItem" | "setItem">;
const store = (): Store | null => {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
};

function readAll(s: Store | null): Record<string, Partial<HostPrefs>> {
  try {
    const v = JSON.parse(s?.getItem(KEY) ?? "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch {
    return {};
  }
}

export function loadHostPrefs(hostId: string, s: Store | null = store()): HostPrefs {
  const p = readAll(s)[hostId] ?? {};
  return {
    lang: p.lang === "en" ? "en" : "nl",
    theme: p.theme === "light" ? "light" : "dark",
    ...(p.pricesIntroSeen === true ? { pricesIntroSeen: true as const } : {}),
  };
}

export function saveHostPrefs(hostId: string, patch: Partial<HostPrefs>, s: Store | null = store()): HostPrefs {
  const all = readAll(s);
  const next = { ...loadHostPrefs(hostId, s), ...patch };
  all[hostId] = next;
  try {
    s?.setItem(KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked: the choice still applies for this shift */
  }
  return next;
}

/** Sets the theme on <html> and the status-bar colour. */
export function applyTheme(theme: Theme) {
  if (typeof document === "undefined") return;
  document.documentElement.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", theme === "light" ? "#f6f1e8" : "#16171a");
}
