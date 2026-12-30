"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { soloLight, type ReaderLive, type SoloLight } from "@/lib/solo-light";

/** While polling and not green, check again this often (Rik, 2026-12-30: turns green without a tap). */
export const SOLO_POLL_MS = 5000;

/**
 * Live status of this iPad's Solo (GET /api/readers), shared by the menu row and the card reader
 * modal so both show the same light and words. `poll`: re-check every SOLO_POLL_MS while not green and
 * the page is visible; stops when the caller unmounts. Never used on the sale path.
 */
export function useSoloStatus(readerId: string | null, poll = false) {
  const [live, setLive] = useState<ReaderLive | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [unpaired, setUnpaired] = useState(false);
  const [loading, setLoading] = useState(false);
  const busy = useRef(false);
  const check = useCallback(async () => {
    if (!readerId || busy.current) return;
    busy.current = true;
    setLoading(true);
    try {
      const res = await fetch("/api/readers", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as { readers?: { id: string; live?: ReaderLive }[] };
      const mine = d.readers?.find((r) => r.id === readerId);
      setUnpaired(!mine);
      setLive(mine?.live ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      busy.current = false;
      setLoading(false);
    }
  }, [readerId]);
  useEffect(() => {
    setLive(undefined);
    setFailed(false);
    setUnpaired(false);
    void check();
  }, [check]);
  const light: SoloLight | null = !readerId ? soloLight(false, null, false) : live === undefined && !failed ? null : soloLight(true, live, failed, unpaired);
  const green = light?.color === "green";
  useEffect(() => {
    if (!poll || !readerId || green) return;
    const t = setInterval(() => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      void check();
    }, SOLO_POLL_MS);
    return () => clearInterval(t);
  }, [poll, readerId, green, check]);
  return { light, live, loading, check };
}
