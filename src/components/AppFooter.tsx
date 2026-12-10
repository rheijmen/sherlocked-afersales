"use client";

import { BUILD_SHA, hardRefresh } from "./ServiceWorker";

const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME;
const builtAt = BUILD_TIME ? new Date(BUILD_TIME).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

/**
 * Small footer (Rik, 2026-12-10, "klein onderaan"): the deploy version, a real hard refresh and a link
 * back to the login screen. Guarded: never during a running payment; with a cart, confirm first.
 * `busy`: "payment" while the Solo has an amount, "cart" while the cart has items, else "idle".
 */
export function AppFooter({ busy, onLogin, info }: { busy: "idle" | "cart" | "payment"; onLogin?: () => void; info?: string }) {
  const guard = (what: string): boolean => {
    if (busy === "payment") {
      window.alert("Niet tijdens het betalen | Not during a payment");
      return false;
    }
    if (busy === "cart") return window.confirm(`Winkelwagen gaat verloren. Toch ${what}? | Cart will be lost. Continue?`);
    return true;
  };
  return (
    <div className="appfoot">
      {info && <span>{info} · </span>}
      <span>
        v {BUILD_SHA}
        {builtAt ? ` · ${builtAt}` : ""}
      </span>
      <button className="linkbtn" onClick={() => guard("vernieuwen") && void hardRefresh()}>
        Refresh
      </button>
      {onLogin && (
        <button className="linkbtn" onClick={() => guard("naar login") && onLogin()}>
          Login
        </button>
      )}
    </div>
  );
}
