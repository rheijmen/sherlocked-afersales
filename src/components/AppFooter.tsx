"use client";

import { SoloArt } from "./SoloArt";
import type { Lang } from "@/lib/i18n";
import type { Theme } from "@/lib/host-prefs";
import { BUILD_SHA, hardRefresh } from "./ServiceWorker";
import { useEffect, useState } from "react";
import { soloLight, type ReaderLive } from "@/lib/solo-light";

const BUILD_TIME = process.env.NEXT_PUBLIC_BUILD_TIME;
// Fixed time zone: server and iPad render the same text (no hydration error #418 on Amsterdam time).
const builtAt = BUILD_TIME ? new Date(BUILD_TIME).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" }) : "";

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

/**
 * The app menu behind the host name (Rik, 2026-12-10): Solo, language, light/dark, Help, Refresh, Log out,
 * version. Language and theme are remembered per host (see lib/host-prefs).
 * Large touch targets, bilingual, little text. Refresh keeps the cart/payment guard.
 */
export function AppMenu(props: { location?: "beurs" | "alchemist"; onLocation?: (l: "beurs" | "alchemist") => void; readerId?: string | null; readerName: string | null; deviceName: string | null; busy: "idle" | "cart" | "payment"; onClose: () => void; onSolo: () => void; onHelp: () => void; onLogout: () => void; onTestPayment?: () => void; lang: Lang; onLang: (l: Lang) => void; theme: Theme; onTheme: (t: Theme) => void }) {
  const L = (nl: string, en: string) => (props.lang === "en" ? en : nl);
  const refresh = () => {
    if (props.busy === "payment") return window.alert(L("Niet tijdens het betalen", "Not during a payment"));
    if (props.busy === "cart" && !window.confirm(L("Winkelwagen gaat verloren. Toch vernieuwen?", "The cart will be lost. Refresh anyway?"))) return;
    void hardRefresh();
  };
  return (
    <div className="modal" role="dialog" aria-label="Menu" onClick={props.onClose}>
      <div className="panel appmenu" onClick={(e) => e.stopPropagation()}>
        <SoloRow readerId={props.readerId ?? null} readerName={props.readerName} deviceName={props.deviceName} L={L} onConnect={props.onSolo} />
        {/* EUR 1.00 on the Solo, refunded right after; never starts a sale (only when the server allows it). */}
        {props.onTestPayment && (
          <button className="menuitem" onClick={props.onTestPayment}>
            <b>{L("Testbetaling € 1", "Test payment €1")}</b>
            <span>{L("Wordt direct teruggestort", "Refunded right away")}</span>
          </button>
        )}
        <div className="menuset">
          <span>Taal | Language</span>
          <div className="lang" role="group" aria-label="Taal | Language">
            {(["nl", "en"] as const).map((l) => (
              <button key={l} className={props.lang === l ? "on" : ""} aria-pressed={props.lang === l} onClick={() => props.onLang(l)}>
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        {/* Where this iPad stands (Rik, 2026-12-15): decides the host list and the Specials tab. */}
        {props.onLocation && (
          <div className="menuset">
            <span>{L("Locatie", "Location")}</span>
            <div className="lang" role="group" aria-label="Locatie | Location">
              {(["beurs", "alchemist"] as const).map((l) => (
                <button key={l} className={props.location === l ? "on" : ""} aria-pressed={props.location === l} onClick={() => props.onLocation!(l)}>
                  {l === "beurs" ? "Beurs" : "Alchemist"}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="menuset">
          <span>{L("Weergave", "Theme")}</span>
          <div className="lang" role="group" aria-label="Weergave | Theme">
            {(["dark", "light"] as const).map((t) => (
              <button key={t} className={props.theme === t ? "on" : ""} aria-pressed={props.theme === t} onClick={() => props.onTheme(t)}>
                {t === "dark" ? L("Donker", "Dark") : L("Licht", "Light")}
              </button>
            ))}
          </div>
        </div>
        <button className="menuitem" onClick={props.onHelp}>
          <b>Help</b>
        </button>
        <button className="menuitem" onClick={refresh}>
          <b>Refresh</b>
          <span>{L("Cache legen", "Clear cache")}</span>
        </button>
        <p className="menuver">
          v {BUILD_SHA}
          {builtAt ? ` · ${builtAt}` : ""}
        </p>
        {/* Bottom bar (Rik, 2026-12-15): close and log out side by side; the only log-out entry in the menu. */}
        <div className="menubar">
          <button className="ghost" onClick={props.onClose}>
            {L("Sluiten", "Close")}
          </button>
          <button className="go" onClick={props.onLogout}>
            {L("Uitloggen", "Log out")}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * The Solo row with a status light (Rik, 2026-12-15), read from SumUp each time the menu opens
 * (GET /api/readers -> live status of this tablet's Solo). See lib/solo-light for the rules.
 */
function SoloRow(props: { readerId: string | null; readerName: string | null; deviceName: string | null; L: (nl: string, en: string) => string; onConnect: () => void }) {
  const { L } = props;
  const [live, setLive] = useState<ReaderLive | undefined>(undefined);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const check = async () => {
    if (!props.readerId) return;
    setLoading(true);
    try {
      const res = await fetch("/api/readers", { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as { readers?: { id: string; live?: ReaderLive }[] };
      setLive(d.readers?.find((r) => r.id === props.readerId)?.live ?? null);
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    void check();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.readerId]);
  const light = loading && live === undefined ? null : soloLight(!!props.readerId, live, failed);
  const text =
    light?.label === "connected"
      ? L("Verbonden", "Connected")
      : light?.label === "battery_low"
        ? L("Batterij leeg", "Battery low")
        : light?.label === "not_connected"
          ? L("Niet verbonden", "Not connected")
          : light?.label === "unknown"
            ? L("Onbekend", "Unknown")
            : L("Controleren…", "Checking…");
  return (
    <div className="menuitem solorow">
      {/* The same drawn Solo as on the pay step (Rik, 2026-12-16), with the status light on its corner. */}
      <span className="soloicon" aria-hidden="true">
        <SoloArt online={light?.label === "not_connected" ? false : null} />
        <span className={`dot ${light?.color ?? "grey"}`} />
      </span>
      <div className="solohead">
        <b>{props.readerName ? `Solo: ${props.readerName}` : "Solo"}</b>
      </div>
      <div className="solostate">
        <span>{text}</span>
        {light?.label === "battery_low" && <span>· {L("Opladen in houder", "Charge in the holder")}</span>}
        {light?.label === "not_connected" && (
          <button className="go small" onClick={props.onConnect}>
            {L("Verbinden", "Connect")}
          </button>
        )}
        {(light?.label === "unknown" || light?.label === "battery_low") && (
          <button className="ghost small" disabled={loading} onClick={() => void check()}>
            Refresh
          </button>
        )}
        {light?.label === "connected" && (
          <button className="linkbtn" onClick={props.onConnect}>
            {L("Wijzig", "Change")}
          </button>
        )}
      </div>
      {props.deviceName && <span className="solodevice">{props.deviceName}</span>}
    </div>
  );
}
