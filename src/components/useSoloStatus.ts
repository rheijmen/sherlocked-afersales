"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { isLowBattery, nextAlarm, soloLight, type ReaderLive, type SoloLight } from "@/lib/solo-light";

/** Background check while a host is logged in (Rik, 2026-12-30). */
export const SOLO_POLL_IDLE_MS = 60_000;
/** While red or orange (or two readings are needed to confirm): sooner, so it goes out by itself. */
export const SOLO_POLL_BAD_MS = 8_000;
/** While the Solo modal is open and not green. */
export const SOLO_POLL_MODAL_MS = 5_000;

export type SoloStatus = {
  readerId: string | null;
  light: SoloLight | null;
  live: ReaderLive | undefined;
  loading: boolean;
  /** Rail lamp: only after two bad readings in a row; null = off. */
  alarm: "red" | "orange" | null;
  /** ask: contact the Solo itself when the last reading is old (a person opened a Solo screen). */
  check: (ask?: boolean) => Promise<void>;
  /** The Solo modal is open: check every SOLO_POLL_MODAL_MS while not green. */
  setModalOpen: (open: boolean) => void;
};

const noop = async () => {};
export const SoloStatusContext = createContext<SoloStatus>({ readerId: null, light: null, live: undefined, loading: false, alarm: null, check: noop, setModalOpen: () => {} });
/** The one shared Solo status (menu row, Solo modal, rail lamp). */
export const useSoloStatus = () => useContext(SoloStatusContext);

/**
 * The one Solo status for this iPad: GET /api/readers/{id} (one SumUp call per reading), kept in
 * HostApp and shared through SoloStatusContext. Background readings only while `background` (a host is
 * logged in), the page is visible and `paused` is false (a payment is running): at once, every 60 s,
 * every 8 s while bad, every 5 s with the modal open and not green, and on return to the foreground or
 * the browser's online/offline event. Readings never touch the idle-logout timer.
 */
export function useSoloMonitor(readerId: string | null, opts: { background: boolean; paused: boolean }): SoloStatus {
  const [live, setLive] = useState<ReaderLive | undefined>(undefined);
  const [light, setLight] = useState<SoloLight | null>(null);
  const [alarm, setAlarm] = useState<"red" | "orange" | null>(null);
  const [loading, setLoading] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const busy = useRef(false);
  const askNext = useRef(false);
  const checkRef = useRef<(ask?: boolean) => Promise<void>>(noop);
  const badCount = useRef(0);
  const wasLow = useRef(false);
  const idRef = useRef(readerId);
  idRef.current = readerId;

  const apply = useCallback((l: SoloLight, liveNow: ReaderLive | undefined, hasReader: boolean) => {
    if (liveNow) wasLow.current = isLowBattery(liveNow.batteryLevel, wasLow.current);
    setLight(l);
    const n = nextAlarm(badCount.current, l, hasReader);
    badCount.current = n.badCount;
    setAlarm(n.alarm);
  }, []);

  const check = useCallback(async (ask = false) => {
    const id = idRef.current;
    if (!id) return apply(soloLight(false, null, false), null, false);
    if (busy.current) {
      // Never lose a person's request to a background reading that is still running.
      if (ask) askNext.current = true;
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) return apply(soloLight(true, undefined, false, { ipadOffline: true }), undefined, true);
    busy.current = true;
    setLoading(true);
    try {
      let res: Response;
      try {
        res = await fetch(`/api/readers/${encodeURIComponent(id)}${ask ? "?ask=1" : ""}`, { cache: "no-store" });
      } catch {
        // The request never reached the server: the iPad has no internet (not the Solo).
        return apply(soloLight(true, undefined, false, { ipadOffline: true }), undefined, true);
      }
      if (id !== idRef.current) return;
      if (!res.ok) return apply(soloLight(true, undefined, true), undefined, true);
      const d = (await res.json().catch(() => null)) as { live?: ReaderLive; unpaired?: boolean } | null;
      if (!d) return apply(soloLight(true, undefined, true), undefined, true);
      const l = d.live ?? null;
      setLive(l);
      apply(soloLight(true, l, false, { unpaired: !!d.unpaired, wasLow: wasLow.current }), l, true);
    } finally {
      busy.current = false;
      setLoading(false);
      if (askNext.current) {
        askNext.current = false;
        void checkRef.current(true);
      }
    }
  }, [apply]);
  checkRef.current = check;

  // A new Solo: start fresh and read at once.
  useEffect(() => {
    setLive(undefined);
    setLight(null);
    setAlarm(null);
    badCount.current = 0;
    wasLow.current = false;
    // Before login nothing is read in the background (the picker reads its own list).
    if (opts.background) void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerId]);

  const running = (opts.background || modalOpen) && !opts.paused;
  const bad = light?.color === "red" || light?.color === "orange";
  const delay = modalOpen && light?.color !== "green" ? SOLO_POLL_MODAL_MS : bad ? SOLO_POLL_BAD_MS : SOLO_POLL_IDLE_MS;

  useEffect(() => {
    if (!running) return;
    const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";
    const t = setTimeout(() => {
      if (visible()) void check();
    }, delay);
    return () => clearTimeout(t);
    // light in deps: every reading schedules the next one.
  }, [running, delay, light, check]);

  // At login (background turns on), on return to the foreground, and when the network changes.
  useEffect(() => {
    if (!running) return;
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const onNet = () => void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onNet);
    window.addEventListener("offline", onNet);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onNet);
      window.removeEventListener("offline", onNet);
    };
  }, [running, check]);

  return useMemo(() => ({ readerId, light, live, loading, alarm: opts.background ? alarm : null, check, setModalOpen }), [readerId, light, live, loading, alarm, opts.background, check]);
}
