"use client";

import { useCallback, useEffect, useState } from "react";
import { eur, maskEmail } from "@/lib/format";
import { useL, useUiLang } from "@/lib/ui-lang";
import type { Lang } from "@/lib/i18n";
import { addDays, amsterdamNow } from "@/lib/rounds/slots";
import { ROUND_DAYS, ROUND_MAX_DAYS, type RoundDay, type RoundLineInput, type RoundSlot, type RoundsResponse } from "@/lib/rounds/types";
import { LiveLoader } from "./LiveLoader";

// "Nog een ronde?" / "Volgende keer" (docs/streams/upsell.md section 8). The host picks a time, turns the tablet
// to the guest (English offer, no host details), the guest agrees, then the amount goes on the Solo.
// No percentages anywhere (Rik, 2026-12-29): the normal price struck through, and the new price.

export type RoundGuest = { ref: string; shortName: string; maskedEmail: string; room: string; start: string; when: "done" | "now" | "next"; players?: number };
export type RoundRecipient = { type: "guest"; guest: RoundGuest } | { type: "email"; email: string; name: string };
export type RoundUi = {
  recipient: RoundRecipient | null;
  players: number;
  /** null: the first day with a time that fits this group. */
  date: string | null;
  offer: { room: string; slot: RoundSlot; /** Quinbook calculated another price than we showed. */ newPriceCents?: number } | null;
};
/** What the pay, fail and done screens need to know. */
export type RoundSale = { line: RoundLineInput; room: string; recipient: RoundRecipient };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const loc = (l: Lang) => (l === "en" ? "en-GB" : "nl-NL");
const asDate = (date: string) => new Date(`${date}T12:00:00Z`);
const part = (date: string, l: Lang, o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat(loc(l), { ...o, timeZone: "UTC" }).format(asDate(date)).replace(".", "");
/** "za 2 jan" / "Sat 2 Jan" */
export const dayLabel = (date: string, l: Lang) => `${part(date, l, { weekday: "short" })} ${Number(date.slice(8))} ${part(date, l, { month: "short" })}`;
const time = (start: string) => start.slice(11, 16);
const minutesUntil = (start: string) => Math.round((Date.parse(`${start}Z`) - Date.parse(`${amsterdamNow(new Date())}Z`)) / 60_000);
const inNl = (m: number) => (m < 60 ? `over ${m} min` : `over ${Math.floor(m / 60)}u${String(m % 60).padStart(2, "0")}`);
const inEn = (m: number) => (m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);

export const recipientLabel = (r: RoundRecipient) => (r.type === "guest" ? { name: r.guest.shortName, mail: r.guest.maskedEmail } : { name: r.name, mail: maskEmail(r.email) });
/** "The Architect · ma 28 dec 10:00 · 5 spelers" */
export const roundLabel = (s: RoundSale, l: Lang) => `${s.room} · ${dayLabel(s.line.start.slice(0, 10), l)} ${time(s.line.start)} · ${s.line.players} ${l === "en" ? "players" : "spelers"}`;

const fits = (d: RoundDay, n: number) => d.rooms.some((r) => r.slots.some((s) => s.prices[n]));

function Price({ list, price, lang }: { list: number; price: number; lang: Lang }) {
  return (
    <>
      {price < list && <s>{eur(list, lang)}</s>}
      {eur(price, lang)}
    </>
  );
}

function Stepper({ n, min, max, label, onChange }: { n: number; min: number; max: number; label: [string, string, string]; onChange: (n: number) => void }) {
  return (
    <div className="rd-step">
      <button className="qb" aria-label={label[1]} disabled={n <= min} onClick={() => onChange(n - 1)}>
        −
      </button>
      <b>{n}</b>
      <button className="qb" aria-label={label[2]} disabled={n >= max} onClick={() => onChange(n + 1)}>
        +
      </button>
      <span className="mut">{label[0]}</span>
    </div>
  );
}

export function RoundFlow(props: {
  ui: RoundUi;
  setUi: (u: RoundUi) => void;
  guests: RoundGuest[] | null;
  loadGuests: () => void;
  onBack: () => void;
  onBook: (s: RoundSale) => void;
}) {
  const { ui, setUi } = props;
  const L = useL();
  const lang = useUiLang();
  const [stage, setStage] = useState<"pick" | "cal" | "guests" | "email">(ui.recipient ? "pick" : "guests");
  const [data, setData] = useState<RoundsResponse | null>(null);
  const [extra, setExtra] = useState<RoundDay | null>(null); // the day picked under "Later"
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(ui.recipient?.type === "email" ? ui.recipient.name : "");
  const [email, setEmail] = useState(ui.recipient?.type === "email" ? ui.recipient.email : "");

  const read = useCallback(async (date?: string): Promise<RoundsResponse | null> => {
    setBusy(true);
    setFailed(false);
    try {
      const r = await fetch(`/api/rounds${date ? `?date=${date}` : ""}`, { cache: "no-store" });
      if (r.status === 401) window.location.reload();
      if (!r.ok) throw new Error(String(r.status));
      return (await r.json()) as RoundsResponse;
    } catch {
      setFailed(true);
      return null;
    } finally {
      setBusy(false);
    }
  }, []);
  const load = useCallback(async () => {
    const week = await read();
    if (!week) return;
    if (ui.date && !week.days.some((d) => d.date === ui.date)) setExtra((await read(ui.date))?.days[0] ?? null);
    setData(week);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [read]);
  useEffect(() => void load(), [load]);
  useEffect(() => {
    if (!ui.recipient) props.loadGuests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Player counts any room takes, from Quinbook's own limits. Outside it (a group of 8): the nearest.
  const counts = [...(data?.days ?? []), ...(extra ? [extra] : [])].flatMap((d) => d.rooms.flatMap((r) => r.slots.flatMap((s) => Object.keys(s.prices).map(Number))));
  const min = counts.length ? Math.min(...counts) : ui.players;
  const max = counts.length ? Math.max(...counts) : ui.players;
  const n = Math.min(max, Math.max(min, ui.players));
  const days = data?.days ?? [];
  const date = ui.date ?? (days.find((d) => fits(d, n)) ?? days[0])?.date ?? null;
  const day = days.find((d) => d.date === date) ?? (extra?.date === date ? extra : null);

  // ---- the guest's screen ----
  if (ui.offer && ui.recipient) {
    const { room, slot, newPriceCents } = ui.offer;
    const today = slot.start.slice(0, 10) === (data?.today ?? amsterdamNow(new Date()).slice(0, 10));
    const ns = Object.keys(slot.prices).map(Number);
    const k = slot.prices[ui.players] ? ui.players : n;
    const p = slot.prices[k];
    const price = newPriceCents ?? p?.priceCents ?? 0;
    return (
      <div className="rd-guest" role="dialog" aria-label={room}>
        <div className="rd-k">{today ? "One more round?" : "Come back for another one?"}</div>
        <h1>{room}</h1>
        <div className="rd-when">
          {today ? "Today" : dayLabel(slot.start.slice(0, 10), "en")} {time(slot.start)}
          {today && ` · ${inEn(Math.max(0, minutesUntil(slot.start)))}`}
        </div>
        <Stepper
          n={k}
          min={Math.min(...ns)}
          max={Math.max(...ns)}
          label={["players", "Fewer players", "More players"]}
          onChange={(players) => setUi({ ...ui, players, offer: { room, slot } })}
        />
        <div className="amt rd-big">{p && <Price list={p.listCents} price={price} lang="en" />}</div>
        {newPriceCents !== undefined && <p className="rd-new">The price has changed. This is the new price.</p>}
        <div className="rd-row">
          <button className="ghost" onClick={() => setUi({ ...ui, offer: null })}>
            Other time
          </button>
          <button className="go" disabled={!p} onClick={() => props.onBook({ line: { type: "round", slotId: slot.id, start: slot.start, players: k, priceCents: price }, room, recipient: ui.recipient! })}>
            Book
          </button>
        </div>
      </div>
    );
  }

  const top = (title: string, back: () => void) => (
    <div className="top">
      <div>
        <button className="back" onClick={back}>
          {L("‹ Terug", "‹ Back")}
        </button>
        <h1 style={{ marginTop: 16 }}>{title}</h1>
      </div>
    </div>
  );

  // ---- who is it for ----
  if (stage === "guests") {
    const order = { done: 0, now: 1, next: 2 };
    const state = { done: L("Net klaar", "Finished"), now: L("Speelt nu", "Playing now"), next: L("Begint straks", "Starting soon") };
    const list = [...(props.guests ?? [])].filter((g) => g.maskedEmail).sort((a, b) => order[a.when] - order[b.when] || (a.when === "next" ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start)));
    return (
      <>
        {top(L("Op naam van", "In the name of"), () => (ui.recipient ? setStage("pick") : props.onBack()))}
        <button className="guest" onClick={() => setStage("email")}>
          <span className="t">@</span>
          <span>
            <b>{L("Ander e-mailadres", "Another email address")}</b>
            <br />
            <span className="e">{L("Naam en e-mail invullen", "Enter name and email")}</span>
          </span>
          <span className="tag">{L("Kies", "Choose")}</span>
        </button>
        {props.guests === null && <p className="note">{L("Gasten laden…", "Loading guests…")}</p>}
        {list.map((g) => (
          <button
            key={g.ref}
            className="guest"
            onClick={() => {
              setUi({ ...ui, recipient: { type: "guest", guest: g } });
              setStage("pick");
            }}
          >
            <span className="t">{new Date(g.start).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })}</span>
            <span>
              <b>{g.shortName}</b> · {g.room}
              <br />
              <span className="e">
                {state[g.when]} · {g.maskedEmail}
              </span>
            </span>
            <span className="tag">{L("Kies", "Choose")}</span>
          </button>
        ))}
      </>
    );
  }
  if (stage === "email") {
    const clean = name.trim().replace(/\s+/g, " ");
    return (
      <>
        {top(L("Op naam van", "In the name of"), () => setStage("guests"))}
        <div className="panel" style={{ maxWidth: 560 }}>
          <label htmlFor="rdname" className="note">
            {L("Naam van de gast", "Guest name")}
          </label>
          <input type="text" id="rdname" autoComplete="off" autoCapitalize="words" value={name} maxLength={80} placeholder={L("Voornaam Achternaam", "First Last")} onChange={(e) => setName(e.target.value)} />
          <label htmlFor="rdmail" className="note" style={{ display: "block", marginTop: 14 }}>
            {L("E-mailadres van de gast", "Guest email address")}
          </label>
          <input type="email" id="rdmail" autoComplete="off" inputMode="email" value={email} placeholder={L("naam@voorbeeld.nl", "name@example.com")} onChange={(e) => setEmail(e.target.value.trim())} />
          <div className="tot">
            <span />
            <button
              className="go"
              disabled={!EMAIL_RE.test(email) || clean.length < 2}
              onClick={() => {
                setUi({ ...ui, recipient: { type: "email", email, name: clean } });
                setStage("pick");
              }}
            >
              {L("Verder", "Next")}
            </button>
          </div>
        </div>
      </>
    );
  }

  // ---- "Later" ----
  if (stage === "cal" && data) {
    const first = addDays(data.today, ROUND_DAYS);
    const lead = (asDate(first).getUTCDay() + 6) % 7; // Monday first
    const cells = Array.from({ length: ROUND_MAX_DAYS - ROUND_DAYS + 1 }, (_, i) => addDays(first, i));
    return (
      <>
        {top(L("Andere datum", "Another date"), () => setStage("pick"))}
        <div className="rd-cal">
          {Array.from({ length: 7 }, (_, i) => (
            <b key={i}>{part(addDays("2027-01-04", i), lang, { weekday: "short" })}</b>
          ))}
          {Array.from({ length: lead }, (_, i) => (
            <span key={`x${i}`} />
          ))}
          {cells.map((d, i) => (
            <button
              key={d}
              className={`rd-cd ${d === date ? "on" : ""}`}
              disabled={busy}
              onClick={async () => {
                const r = await read(d);
                if (!r?.days[0]) return;
                setExtra(r.days[0]);
                if (r.rosterUnavailable) setData({ ...data, rosterUnavailable: true });
                setUi({ ...ui, date: d });
                setStage("pick");
              }}
            >
              {Number(d.slice(8))}
              {(i === 0 || d.endsWith("-01")) && <small>{part(d, lang, { month: "short" })}</small>}
            </button>
          ))}
        </div>
        {failed && <p className="note bad">{L("Tijden ophalen lukt niet. Probeer het opnieuw.", "Could not fetch the times. Please try again.")}</p>}
        <LiveLoader active={busy} label={L("Tijden ophalen", "Fetching times")} onRetry={() => void load()} onClose={() => setBusy(false)} />
      </>
    );
  }

  // ---- pick a time ----
  const who = ui.recipient ? recipientLabel(ui.recipient) : null;
  const later = date && days.length && !days.some((d) => d.date === date) ? date : null;
  return (
    <>
      <LiveLoader active={busy && !data} label={L("Tijden ophalen", "Fetching times")} onRetry={() => void load()} onClose={props.onBack} />
      {top(L("Nog een ronde?", "One more round?"), props.onBack)}
      <div className="rd-sum">
        <div className="rd-pill">
          <span>
            {L("Op naam van", "In the name of")} {who?.name ?? "–"} <small>{who?.mail}</small>
          </span>
          <button
            onClick={() => {
              props.loadGuests();
              setStage("guests");
            }}
          >
            {L("Andere gast", "Another guest")}
          </button>
        </div>
        <Stepper n={n} min={min} max={max} label={[L("spelers", "players"), L("Minder spelers", "Fewer players"), L("Meer spelers", "More players")]} onChange={(k) => setUi({ ...ui, players: k })} />
      </div>
      {data?.rosterUnavailable ? (
        <Problem text={L("Rooster niet bereikbaar. Zonder rooster weten we niet of er een host is.", "Roster not available. Without it we do not know whether there is a host.")} again={L("Opnieuw", "Retry")} onRetry={() => void load()} />
      ) : failed && !data ? (
        <Problem text={L("Quinbook niet bereikbaar. Er zijn nu geen tijden te zien.", "Quinbook not available. No times to show right now.")} again={L("Opnieuw", "Retry")} onRetry={() => void load()} />
      ) : (
        data && (
          <>
            <div className="rd-days">
              {days.map((d, i) => (
                <button key={d.date} className={`rd-day ${d.date === date ? "on" : ""}`} disabled={!fits(d, n)} onClick={() => setUi({ ...ui, players: n, date: d.date })}>
                  {i === 0 ? L("Vandaag", "Today") : i === 1 ? L("Morgen", "Tomorrow") : `${part(d.date, lang, { weekday: "short" })} ${Number(d.date.slice(8))}`}
                  <small>{i < 2 ? `${part(d.date, lang, { weekday: "short" })} ${Number(d.date.slice(8))}` : part(d.date, lang, { month: "short" })}</small>
                </button>
              ))}
              <button className={`rd-day ${later ? "on" : ""}`} onClick={() => setStage("cal")}>
                {later ? `${part(later, lang, { weekday: "short" })} ${Number(later.slice(8))}` : "Later"}
                <small>{later ? part(later, lang, { month: "short" }) : L("kalender", "calendar")}</small>
              </button>
            </div>
            <div className="rd-rooms">
              {day?.rooms.map((r) => {
                const slots = r.slots.filter((s) => s.prices[n]);
                const why = r.empty === "full" ? L("Vol", "Full") : r.empty === "no_host" ? L("Geen host", "No host") : slots.length ? null : L(`Niet voor ${n} spelers`, `Not for ${n} players`);
                return (
                  <div key={r.iEvent} className={`rd-room ${why ? "off" : ""}`}>
                    <h2>{r.room}</h2>
                    {why && <div className="rd-why">{why}</div>}
                    {slots.map((s) => (
                      <button
                        key={`${s.id}${s.start}`}
                        className="rd-slot"
                        onClick={() => {
                          const next = { ...ui, players: n, date: day.date, offer: { room: r.room, slot: s } };
                          setUi(next);
                          if (!ui.recipient) setStage("guests");
                        }}
                      >
                        <span>
                          {time(s.start)}
                          {day.date === data.today && <small>{lang === "en" ? inEn(Math.max(0, minutesUntil(s.start))) : inNl(Math.max(0, minutesUntil(s.start)))}</small>}
                        </span>
                        <span className="rd-p">
                          <Price list={s.prices[n].listCents} price={s.prices[n].priceCents} lang={lang} />
                        </span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
          </>
        )
      )}
    </>
  );
}

function Problem({ text, again, onRetry }: { text: string; again: string; onRetry: () => void }) {
  return (
    <div className="panel" role="alert">
      <p style={{ marginTop: 0 }}>{text}</p>
      <button className="go" onClick={onRetry}>
        {again}
      </button>
    </div>
  );
}
