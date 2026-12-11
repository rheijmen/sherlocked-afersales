"use client";

import { useCallback, useEffect, useState } from "react";
import { CATALOGUE_MAX_AGE_MS } from "@/config/app";
import type { Catalogue } from "@/lib/catalogue/types";
import { gateInfoFrom, type GateInfo } from "@/lib/gate-refusal";

// The tablet keeps the catalogue in localStorage: shown at start, refreshed on every start, at login
// and when the copy is older than a day.
// The service worker additionally caches /api/catalogue and product images for offline starts.
// Price and stock are re-checked server-side before every payment, so a day-old copy is safe.

const KEY = "aftersales:catalogue:v1";
type Stored = { fetchedAt: number; catalogue: Catalogue };

function readStored(): Stored | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}

function writeStored(s: Stored) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage full or blocked: keep the in-memory copy */
  }
}

/** Why the catalogue could not be loaded: Quinbook refused the login, Quinbook unreachable, or live misconfigured. */
export type CatalogueErrorKind = "auth" | "stock" | "misconfigured" | "network" | "device";

function dropStored() {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

/**
 * `serverMode`: the server's data mode from /api/config. A stored copy from the other mode is
 * dropped, so a live tablet never shows a stored demo catalogue (Rik, 2026-12-09).
 */
export function useCatalogue(serverMode: "demo" | "live" | null = null) {
  const [state, setState] = useState<{ catalogue: Catalogue | null; fetchedAt: number | null; error: string | null; errorKind: CatalogueErrorKind | null; gateInfo: GateInfo | null; loading: boolean }>({
    catalogue: null,
    fetchedAt: null,
    error: null,
    errorKind: null,
    gateInfo: null,
    loading: true,
  });

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const res = await fetch("/api/catalogue", { cache: "no-store" });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string; stage?: string };
        const gate = gateInfoFrom(res.status, body);
        if (res.status === 401) {
          try {
            localStorage.removeItem(KEY); // iPad not (or no longer) enrolled: drop the cached catalogue
          } catch {
            /* storage unavailable */
          }
          setState((s) => ({ ...s, catalogue: null }));
        }
        const kind: CatalogueErrorKind = gate ? "device" : body.error === "live_misconfigured" ? "misconfigured" : body.stage === "auth" ? "auth" : "stock";
        setState((s) => ({ ...s, loading: false, error: `HTTP ${res.status}`, errorKind: kind, gateInfo: gate }));
        return;
      }
      const catalogue = (await res.json()) as Catalogue;
      const stored = { fetchedAt: Date.now(), catalogue };
      writeStored(stored);
      setState({ catalogue, fetchedAt: stored.fetchedAt, error: null, errorKind: null, gateInfo: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e), errorKind: "network" }));
    }
  }, []);

  useEffect(() => {
    const stored = readStored();
    if (stored) setState((s) => ({ ...s, catalogue: stored.catalogue, fetchedAt: stored.fetchedAt, loading: false }));
    // Show the stored copy at once (offline start), but always fetch a fresh one on start: a copy
    // kept for up to a day hid catalogue changes (new items, stock, demo -> live; Rik, 2026-12-09).
    void refresh();
    // A tablet stays on all day: check hourly whether the copy is older than a day.
    const t = setInterval(() => {
      const s = readStored();
      if (!s || Date.now() - s.fetchedAt > CATALOGUE_MAX_AGE_MS) void refresh();
    }, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh]);

  // Never show a copy from the other data mode (e.g. a stored demo catalogue on a live server).
  useEffect(() => {
    if (!serverMode || !state.catalogue || state.catalogue.source === serverMode) return;
    dropStored();
    setState((s) => ({ ...s, catalogue: null, fetchedAt: null }));
  }, [serverMode, state.catalogue]);

  return { ...state, refresh };
}
