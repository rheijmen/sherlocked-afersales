"use client";

import { useEffect } from "react";
import { RELOADED_FOR_KEY, shouldReload } from "@/lib/app-version";

export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev";

/** Set by the app while a cart or payment is open: no automatic reload then. */
export function setAppBusy(busy: boolean) {
  (window as unknown as { __aftersalesBusy?: boolean }).__aftersalesBusy = busy;
}
const appBusy = () => !!(window as unknown as { __aftersalesBusy?: boolean }).__aftersalesBusy;

type ResumeWriter = (keepCart: boolean) => void;
/** HostApp registers how to note the logged-in host (and the cart) before a self-update reload. */
export function setResumeWriter(w: ResumeWriter | null) {
  (window as unknown as { __aftersalesResume?: ResumeWriter | null }).__aftersalesResume = w;
}
const writeResume = (keepCart: boolean) => {
  try {
    (window as unknown as { __aftersalesResume?: ResumeWriter | null }).__aftersalesResume?.(keepCart);
  } catch {
    /* ignore */
  }
};

/** The live build from the server, or null (offline, gate, error). */
async function liveBuild(): Promise<string | null> {
  try {
    const r = await fetch("/api/version", { cache: "no-store" });
    if (!r.ok) return null;
    const j = (await r.json()) as { build?: unknown };
    return typeof j.build === "string" ? j.build : null;
  } catch {
    return null;
  }
}
const reloadedFor = () => {
  try {
    return localStorage.getItem(RELOADED_FOR_KEY);
  } catch {
    return null;
  }
};

/**
 * Self-update now: note host (and cart, when asked), remember the build we reload for (one try per
 * live build: no loop if the reload still lands on an old bundle), then the hard refresh of
 * Settings > Refresh, which drops the service worker and its caches so the new bundle is fetched.
 */
export async function updateNow(live: string, keepCart: boolean) {
  writeResume(keepCart);
  try {
    localStorage.setItem(RELOADED_FOR_KEY, live);
  } catch {
    /* ignore */
  }
  await hardRefresh();
}

/**
 * Called when the server refused a sale: is this tablet on an old version? Then the caller shows
 * "Nieuwe versie beschikbaar" and calls updateNow(live, true) (the cart survives the reload).
 */
export async function outdatedBuild(): Promise<string | null> {
  const live = await liveBuild();
  return shouldReload(BUILD_SHA, live, reloadedFor()) ? live : null;
}

/** How often an open tablet asks for the live build (Rik, 2026-12-16: every 5 minutes). */
const VERSION_CHECK_MS = 5 * 60 * 1000;

// Registers public/sw.js (installable PWA, offline catalogue and images). The script URL carries
// the build sha, so each deploy installs a new worker with its own caches (skipWaiting +
// clients.claim in sw.js); when it takes over, the page reloads once, unless a sale is open, in
// which case it reloads as soon as the app is idle again.
export default function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // In dev the SW would cache stale bundles; only register in production builds.
    if (process.env.NODE_ENV !== "production") return;
    const hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register(`/sw.js?v=${encodeURIComponent(BUILD_SHA)}`, { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("SW registration failed", e));
    let reloading = false;
    let pending = false;
    const reload = () => {
      if (reloading) return;
      if (appBusy()) {
        pending = true;
        return;
      }
      reloading = true;
      window.location.reload();
    };
    const onController = () => {
      if (hadController) reload(); // first install: nothing old to replace
    };
    navigator.serviceWorker.addEventListener("controllerchange", onController);
    const idleCheck = window.setInterval(() => pending && !appBusy() && reload(), 5000);
    // A Home Screen app that is resumed does not navigate, so it would not look for a new version.
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 2 * 60 * 1000) return;
      last = Date.now();
      navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onController);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(idleCheck);
    };
  }, []);

  // Self-update (Rik, 2026-12-16): the service worker alone does not catch a new deploy on an open
  // Home Screen app (it re-checks the old sw.js?v=<old sha>, which is byte-identical). So ask the server
  // which build is live: at start, on resume, and every 5 minutes. A newer build reloads at the next
  // safe moment (no cart, no payment, not on the paid screen: setAppBusy), at most once per build.
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" && !process.env.NEXT_PUBLIC_VERSION_CHECK) return;
    let pendingLive: string | null = null;
    let lastCheck = 0;
    let stopped = false;
    const tryReload = () => {
      if (stopped || !pendingLive || appBusy()) return;
      const live = pendingLive;
      pendingLive = null;
      void updateNow(live, false);
    };
    const check = async () => {
      if (stopped || Date.now() - lastCheck < 30_000) return tryReload();
      lastCheck = Date.now();
      const live = await liveBuild();
      if (shouldReload(BUILD_SHA, live, reloadedFor())) {
        if (pendingLive !== live) console.info("new app version available", { running: BUILD_SHA, live });
        pendingLive = live;
      }
      tryReload();
    };
    const first = window.setTimeout(() => void check(), 3000);
    const every = window.setInterval(() => void check(), VERSION_CHECK_MS);
    // Busy now, safe later: look again shortly after the cart is emptied or the sale ends.
    const idle = window.setInterval(tryReload, 5000);
    const onVisible = () => document.visibilityState === "visible" && void check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", onVisible);
    return () => {
      stopped = true;
      window.clearTimeout(first);
      window.clearInterval(every);
      window.clearInterval(idle);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", onVisible);
    };
  }, []);
  return null;
}

/** Hard refresh: unregister workers, empty Cache Storage, drop stored catalogue/hosts, reload from the network. */
export async function hardRefresh() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations?.()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
  } catch {
    /* ignore */
  }
  try {
    const keys = (await caches?.keys?.()) ?? [];
    await Promise.all(keys.map((k) => caches.delete(k)));
  } catch {
    /* ignore */
  }
  try {
    for (const k of ["aftersales:catalogue:v1", "aftersales:config:v1"]) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
  window.location.replace(`/?refresh=${Date.now()}`);
}
