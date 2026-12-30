"use client";

import { useEffect, useState } from "react";

/**
 * Full-screen lock while live data loads (Rik, 2026-12-10): blocks every tap (rail and cart too),
 * shows a simple gold ring spinner on a darkened background (Rik: "KISS") and a few words.
 * Safety: after `timeoutMs` the lock lifts into a panel with "Retry" and "Close", so a host is never stuck.
 * Inline SVG + CSS only; animations stop under prefers-reduced-motion.
 */
export function LiveLoader({ active, label = "Live info ophalen | Fetching live info", timeoutMs = 15000, onRetry, onClose }: { active: boolean; label?: string; timeoutMs?: number; onRetry?: () => void; onClose?: () => void }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    setLate(false);
    if (!active) return;
    const t = window.setTimeout(() => setLate(true), timeoutMs);
    return () => window.clearTimeout(t);
  }, [active, timeoutMs]);
  if (!active) return null;
  return (
    <div
      className="liveload"
      role="alert"
      aria-busy={!late}
      // Swallow every touch and click under the overlay.
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <div className={late ? "liveload-box" : "liveload-plain"}>
        {!late ? (
          <>
            <span className="ll-spin" aria-hidden="true" />
            <p className="ll-text">{label}</p>
          </>
        ) : (
          <>
            <p className="ll-text">Duurt te lang | Taking too long</p>
            <p className="actions">
              {onRetry && (
                <button className="go" onClick={onRetry}>
                  Opnieuw | Retry
                </button>
              )}
              {onClose && (
                <button className="ghost" onClick={onClose}>
                  Sluiten | Close
                </button>
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
