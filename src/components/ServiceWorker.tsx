"use client";

import { useEffect } from "react";

// Registers public/sw.js (installable PWA, offline catalogue and images).
export default function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // In dev the SW would cache stale bundles; only register in production builds.
    if (process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("SW registration failed", e));
    // A Home Screen app that is resumed does not navigate, so it would not look for a new version.
    // Check when it becomes visible again (at most every 10 minutes); the new worker takes over on
    // the next launch.
    let last = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 10 * 60 * 1000) return;
      last = Date.now();
      navigator.serviceWorker.getRegistration().then((r) => r?.update()).catch(() => {});
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);
  return null;
}
