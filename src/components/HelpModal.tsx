"use client";

import { useEffect, useState } from "react";
import { commissionText, paidCommission, type CommissionLine } from "@/lib/help";

// Host help for problems (Rik, 2026-12-15), behind Help in the menu. Short tap-to-open questions with
// 2-3 steps. One answer is live from OS (/api/help): commission per category. On Call removed (Rik, 2026-12-16).
// The guest chat ("Vragen?") on the voucher screen is separate and unchanged.

type L = (nl: string, en: string) => string;
type HelpData = { commission: CommissionLine[] | null };

const CATEGORY_NAME: Record<string, [string, string]> = {
  players: ["Players", "Players"],
  vouchers: ["Vouchers", "Vouchers"],
  clothing: ["Kleding", "Clothing"],
  shop: ["Shop", "Shop"],
  specials: ["Specials", "Specials"],
  free_amount: ["Vrij bedrag", "Free amount"],
};

function Steps({ items }: { items: string[] }) {
  return (
    <ol className="helpsteps">
      {items.map((s) => (
        <li key={s}>{s}</li>
      ))}
    </ol>
  );
}

export function HelpModal({ lang, onClose }: { lang: "nl" | "en"; onClose: () => void }) {
  const L: L = (nl, en) => (lang === "en" ? en : nl);
  const [open, setOpen] = useState<number | null>(null);
  const [data, setData] = useState<HelpData | null>(null);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    fetch("/api/help", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: HelpData | null) => setData(d))
      .catch(() => setData(null))
      .finally(() => setLoaded(true));
  }, []);

  const items: { q: string; body: React.ReactNode }[] = [
    {
      q: L("Solo verbindt niet", "Solo does not connect"),
      body: <Steps items={[L("Zet de Solo aan en wacht op “Ready”.", "Switch the Solo on and wait for “Ready”."), L("Instellingen › Verbinden.", "Settings › Connect."), L("Lukt het niet: Solo herstarten.", "Still not: restart the Solo.")]} />,
    },
    {
      q: L("Batterij Solo leeg", "Solo battery empty"),
      body: <Steps items={[L("Zet de Solo in de houder.", "Put the Solo in its holder."), L("Probeer het na een paar minuten opnieuw.", "Try again after a few minutes.")]} />,
    },
    {
      q: L("Betaling blijft hangen", "Payment hangs"),
      body: <Steps items={[L("Wacht 30 seconden.", "Wait 30 seconds."), L("Tik “Controleer betaling”.", "Tap “Check payment”."), L("Nooit opnieuw laten pinnen voordat het gecontroleerd is.", "Never let the guest pay again before it is checked.")]} />,
    },
    {
      q: L("Gast betaalde, app zegt van niet", "Guest paid, the app says no"),
      body: <Steps items={[L("Tik “Controleer betaling”.", "Tap “Check payment”."), L("Nog steeds niet: noteer tijd en bedrag en meld het de manager.", "Still not: note the time and amount and tell the manager.")]} />,
    },
    {
      q: L("Artikel of maat op", "Item or size sold out"),
      body: <Steps items={[L("Laat een vergelijkbaar artikel of een andere maat zien.", "Show a similar item or another size."), L("Staat “op” maar ligt het er nog: tik erop en meld het.", "Shows “sold out” but it is still there: tap it and report it.")]} />,
    },
    {
      q: L("Gast staat niet bij Players", "Guest not in Players"),
      body: <Steps items={[L("Zoek op een ander e-mailadres.", "Search by another email address."), L("Kijk bij “Moet nog beginnen” of “Net gespeeld”.", "Look under “Still to start” or “Just played”.")]} />,
    },
    {
      q: L("Voucher-mail niet ontvangen", "Voucher email not received"),
      body: <Steps items={[L("Laat de gast in de spam kijken.", "Ask the guest to check spam."), L("Controleer het e-mailadres in de bestelling.", "Check the email address in the order.")]} />,
    },
    {
      q: L("Uitgelogd tijdens een verkoop", "Logged out during a sale"),
      body: <Steps items={[L("Log opnieuw in.", "Log in again."), L("Vul de winkelwagen opnieuw.", "Fill the cart again.")]} />,
    },
    {
      q: L("Waar krijg ik commissie op?", "What earns commission?"),
      body: (
        <>
          {/* Only what is paid out (Rik, 2026-12-15): categories whose live rule is above EUR 0, nothing else. */}
          {data?.commission ? (
            paidCommission(data.commission).length ? (
              <ul className="helplist">
                {paidCommission(data.commission).map((c) => (
                  <li key={c.category}>
                    {L(...(CATEGORY_NAME[c.category] ?? [c.category, c.category]))}: <b>{commissionText(c, lang)}</b>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="note">{L("Nu geen commissie.", "No commission right now.")}</p>
            )
          ) : (
            <p className="note">{loaded ? L("Bedragen nu niet te laden.", "Amounts cannot be loaded now.") : L("Laden…", "Loading…")}</p>
          )}
        </>
      ),
    },
    {
      q: L("Verkeerde locatie of verkeerde hosts?", "Wrong location or wrong hosts?"),
      body: (
        <Steps
          items={[
            L("De locatie staat op deze iPad; onderaan het inlogscherm (Beurs of Alchemist).", "The location is stored on this iPad; see the bottom of the login screen (Beurs or Alchemist)."),
            L("Wijzigen: Instellingen › Locatie.", "Change it: Settings › Location."),
            L("Na opnieuw installeren of Safari-gegevens wissen vraagt de app het opnieuw.", "After reinstalling or clearing Safari data the app asks again."),
          ]}
        />
      ),
    },
    {
      q: L("“No access”", "“No access”"),
      body: <Steps items={[L("Zet de iPad op de Beurs-wifi.", "Put the iPad on the Beurs wifi."), L("Tik Refresh.", "Tap Refresh.")]} />,
    },
  ];

  return (
    <div className="modal" role="dialog" aria-label="Help" onClick={onClose}>
      <div className="panel appmenu helpmodal" onClick={(e) => e.stopPropagation()}>
        <h2>Help</h2>
        <div className="helpitems">
          {items.map((it, i) => (
            <div key={it.q} className={`helpitem ${open === i ? "open" : ""}`}>
              <button className="helpq" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
                <span>{it.q}</span>
                <span aria-hidden="true">{open === i ? "−" : "+"}</span>
              </button>
              {open === i && <div className="helpa">{it.body}</div>}
            </div>
          ))}
        </div>
        <button className="ghost" onClick={onClose}>
          {L("Sluiten", "Close")}
        </button>
      </div>
    </div>
  );
}
