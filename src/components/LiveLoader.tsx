"use client";

import { useEffect, useState } from "react";

/**
 * Full-screen lock while live data loads (Rik, 2026-12-10): blocks every tap (rail and cart too),
 * shows a small Sherlocked animation (a gold magnifying glass circling a turning dial) and a few words.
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
      <div className="liveload-box">
        {!late ? (
          <>
            <svg className="ll-art" viewBox="0 0 120 120" aria-hidden="true">
              <g className="ll-dial">
                <circle cx="60" cy="60" r="40" fill="none" stroke="var(--line)" strokeWidth="2" />
                {Array.from({ length: 24 }, (_, i) => (
                  <line key={i} x1="60" y1="22" x2="60" y2={i % 6 === 0 ? 30 : 26} stroke="var(--gold)" strokeWidth={i % 6 === 0 ? 2.5 : 1.2} transform={`rotate(${i * 15} 60 60)`} />
                ))}
              </g>
              <g className="ll-glass">
                <circle cx="60" cy="24" r="11" fill="rgba(218,165,31,.12)" stroke="var(--gold2)" strokeWidth="3" />
                <line x1="68" y1="32" x2="76" y2="40" stroke="var(--gold2)" strokeWidth="4" strokeLinecap="round" />
              </g>
              <circle className="ll-dot" cx="60" cy="60" r="4" fill="var(--gold)" />
            </svg>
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
