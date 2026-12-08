"use client";

import { useEffect } from "react";

// Registers public/sw.js (installable PWA, offline catalogue and images).
export default function ServiceWorker() {
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    // In dev the SW would cache stale bundles; only register in production builds.
    if (process.env.NODE_ENV !== "production") return;
    navigator.serviceWorker.register("/sw.js", { scope: "/", updateViaCache: "none" }).catch((e) => console.warn("SW registration failed", e));
  }, []);
  return null;
}
