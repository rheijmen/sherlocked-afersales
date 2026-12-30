"use client";

import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import type { Lang } from "@/lib/i18n";
import { TEXT } from "@/lib/i18n";
import { pick } from "@/lib/ui-lang";

type Box = { left: number; top: number; right: number; bottom: number };
const PAD = 10;

/**
 * One-time introduction (Rik, 2026-12-30): hosts did not find the room prices, top right on the voucher
 * screen. The screen dims except for the real buttons (room prices and NL | EN), which stay tappable:
 * the overlay is clipped around them, and a clipped-out area does not catch taps. It follows the on-screen
 * language, so a tap on EN turns this card English as well. Only the button closes it for good.
 */
export function PricesIntro({ target, lang, onDone }: { target: RefObject<HTMLElement | null>; lang: Lang; onDone: () => void }) {
  const L = pick(lang);
  const [box, setBox] = useState<Box | null>(null);
  const go = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    const el = target.current;
    if (!el) return;
    // Every frame while open: the buttons also move without resizing (an open-invoice line above, a font).
    let raf = 0;
    const measure = () => {
      const q = el.getBoundingClientRect();
      const n = { left: q.left - PAD, top: q.top - PAD, right: q.right + PAD, bottom: q.bottom + PAD };
      setBox((o) => (o && o.left === n.left && o.top === n.top && o.right === n.right && o.bottom === n.bottom ? o : n));
      raf = requestAnimationFrame(measure);
    };
    measure();
    return () => cancelAnimationFrame(raf);
  }, [target]);
  const ready = !!box;
  useLayoutEffect(() => {
    if (ready) go.current?.focus({ preventScroll: true });
  }, [ready]);
  if (!box) return null;
  const { left: l, top: t, right: r, bottom: b } = box;
  // Full screen minus the box (one outline that walks in and around the hole).
  const hole = `polygon(0 0, 0 100%, ${l}px 100%, ${l}px ${t}px, ${r}px ${t}px, ${r}px ${b}px, ${l}px ${b}px, ${l}px 100%, 100% 100%, 100% 0)`;
  return (
    <>
      <div className="introdim" style={{ clipPath: hole }} />
      <div className="introring" style={{ left: l, top: t, width: r - l, height: b - t }} />
      <div className="panel introcard" role="dialog" aria-labelledby="introtitle" style={{ top: b + 14 }}>
        <h2 id="introtitle">{L("Handig om te weten", "Good to know")}</h2>
        <p>
          <b>{TEXT[lang].roomPrices}</b>
          {L("Wat elke kamer kost, per aantal spelers.", "What each room costs, per number of players.")}
        </p>
        <p>
          <b>NL | EN</b>
          {L("De taal van dit scherm, voor je gast. Je eigen taal kies je bij Instellingen.", "The language of this screen, for your guest. Choose your own language in Settings.")}
        </p>
        <div className="row">
          {lang === "nl" && <span className="note">English? Tap EN.</span>}
          <button className="go" ref={go} onClick={onDone}>
            {L("Duidelijk", "Got it")}
          </button>
        </div>
      </div>
    </>
  );
}
