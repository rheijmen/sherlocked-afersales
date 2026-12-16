"use client";

import { useEffect } from "react";

export const BUILD_SHA = process.env.NEXT_PUBLIC_BUILD_SHA ?? "dev";

/** Set by the app while a cart or payment is open: no automatic reload then. */
export function setAppBusy(busy: boolean) {
  (window as unknown as { __aftersalesBusy?: boolean }).__aftersalesBusy = busy;
}
const appBusy = () => !!(window as unknown as { __aftersalesBusy?: boolean }).__aftersalesBusy;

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
