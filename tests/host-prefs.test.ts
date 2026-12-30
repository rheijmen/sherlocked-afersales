import { describe, expect, it } from "vitest";
import { DEFAULT_PREFS, loadHostPrefs, saveHostPrefs } from "@/lib/host-prefs";

const mem = () => {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m };
};

describe("host prefs (language and theme per host, Rik 2026-12-10)", () => {
  it("defaults to NL and dark for an unknown host or without storage", () => {
    expect(loadHostPrefs("l1nda-1", mem())).toEqual(DEFAULT_PREFS);
    expect(loadHostPrefs("l1nda-1", null)).toEqual(DEFAULT_PREFS);
  });
  it("remembers each host separately and merges partial changes", () => {
    const s = mem();
    saveHostPrefs("l1nda-1", { lang: "en" }, s);
    saveHostPrefs("l1nda-1", { theme: "light" }, s);
    saveHostPrefs("l1nda-2", { theme: "light" }, s);
    expect(loadHostPrefs("l1nda-1", s)).toEqual({ lang: "en", theme: "light" });
    expect(loadHostPrefs("l1nda-2", s)).toEqual({ lang: "nl", theme: "light" });
    expect(loadHostPrefs("l1nda-3", s)).toEqual(DEFAULT_PREFS);
  });
  it("remembers per host that the room prices introduction was closed, through later choices (Rik 2026-12-30)", () => {
    const s = mem();
    saveHostPrefs("l1nda-1", { lang: "en" }, s); // a host from before the introduction still gets it once
    expect(loadHostPrefs("l1nda-1", s).pricesIntroSeen).toBeUndefined();
    saveHostPrefs("l1nda-1", { pricesIntroSeen: true }, s);
    saveHostPrefs("l1nda-1", { theme: "light" }, s);
    expect(loadHostPrefs("l1nda-1", s)).toEqual({ lang: "en", theme: "light", pricesIntroSeen: true });
    expect(loadHostPrefs("l1nda-2", s).pricesIntroSeen).toBeUndefined();
  });
  it("survives corrupt or hostile storage and blocked writes", () => {
    const s = mem();
    s.m.set("aftersales.hostPrefs.v1", "{not json");
    expect(loadHostPrefs("l1nda-1", s)).toEqual(DEFAULT_PREFS);
    s.m.set("aftersales.hostPrefs.v1", JSON.stringify({ "l1nda-1": { lang: "fr", theme: "neon" } }));
    expect(loadHostPrefs("l1nda-1", s)).toEqual(DEFAULT_PREFS);
    const blocked = { getItem: () => null, setItem: () => { throw new Error("QuotaExceeded"); } };
    expect(saveHostPrefs("l1nda-1", { lang: "en" }, blocked)).toEqual({ lang: "en", theme: "dark" });
  });
});
