"use client";

import { useCallback, useEffect, useState } from "react";
import { CATALOGUE_MAX_AGE_MS } from "@/config/app";
import type { Catalogue } from "@/lib/catalogue/types";

// The tablet keeps the catalogue in localStorage and refreshes it once a day (or on demand).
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

export function useCatalogue() {
  const [state, setState] = useState<{ catalogue: Catalogue | null; fetchedAt: number | null; error: string | null; loading: boolean }>({
    catalogue: null,
    fetchedAt: null,
    error: null,
    loading: true,
  });

  const refresh = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    try {
      const res = await fetch("/api/catalogue", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const catalogue = (await res.json()) as Catalogue;
      const stored = { fetchedAt: Date.now(), catalogue };
      writeStored(stored);
      setState({ catalogue, fetchedAt: stored.fetchedAt, error: null, loading: false });
    } catch (e) {
      setState((s) => ({ ...s, loading: false, error: e instanceof Error ? e.message : String(e) }));
    }
  }, []);

  useEffect(() => {
    const stored = readStored();
    if (stored) setState({ catalogue: stored.catalogue, fetchedAt: stored.fetchedAt, error: null, loading: false });
    if (!stored || Date.now() - stored.fetchedAt > CATALOGUE_MAX_AGE_MS) void refresh();
    // A tablet stays on all day: check hourly whether the copy is older than a day.
    const t = setInterval(() => {
      const s = readStored();
      if (!s || Date.now() - s.fetchedAt > CATALOGUE_MAX_AGE_MS) void refresh();
    }, 60 * 60 * 1000);
    return () => clearInterval(t);
  }, [refresh]);

  return { ...state, refresh };
}
