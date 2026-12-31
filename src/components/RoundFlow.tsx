"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { eur, maskEmail } from "@/lib/format";
import { useL, useUiLang } from "@/lib/ui-lang";
import type { Lang } from "@/lib/i18n";
import { addDays, amsterdamNow } from "@/lib/rounds/slots";
import { ROUND_MAX_DAYS, type RoundDay, type RoundLineInput, type RoundSlot, type RoundsResponse } from "@/lib/rounds/types";

// "Next Game?" in the menu: another round today, or a next visit (docs/streams/upsell.md section 8). Picking a date
// works like "Reschedule" in the booking portal (Rik, 2026-12-31): month chips, a strip of days, a calendar, then
// the times; here for four rooms at once, one row per room. The host picks a time, turns the tablet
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
const longDay = (date: string, l: Lang) => part(date, l, { weekday: "long", day: "numeric", month: "long", year: "numeric" });
const minutesUntil = (start: string) => Math.round((Date.parse(`${start}Z`) - Date.parse(`${amsterdamNow(new Date())}Z`)) / 60_000);
const inNl = (m: number) => (m < 60 ? `over ${m} min` : `over ${Math.floor(m / 60)}u${String(m % 60).padStart(2, "0")}`);
const inEn = (m: number) => (m < 60 ? `in ${m} min` : `in ${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`);

export const recipientLabel = (r: RoundRecipient) => (r.type === "guest" ? { name: r.guest.shortName, mail: r.guest.maskedEmail } : { name: r.name, mail: maskEmail(r.email) });
/** "The Architect · ma 28 dec 10:00 · 5 spelers" */
export const roundLabel = (s: RoundSale, l: Lang) => `${s.room} · ${dayLabel(s.line.start.slice(0, 10), l)} ${time(s.line.start)} · ${s.line.players} ${l === "en" ? "players" : "spelers"}`;

const fits = (d: RoundDay, n: number) => d.rooms.some((r) => r.slots.some((s) => s.prices[n]));

/** The price most times of a room have, so it is said once per room and only an exception on the tile. */
function usualPrice(slots: RoundSlot[], n: number) {
  const count = new Map<number, number>();
  for (const s of slots) count.set(s.prices[n].priceCents, (count.get(s.prices[n].priceCents) ?? 0) + 1);
  const best = [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
  return slots.find((s) => s.prices[n].priceCents === best)?.prices[n] ?? null;
}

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
  onBook: (s: RoundSale) => void;
}) {
  const { ui, setUi } = props;
  const L = useL();
  const lang = useUiLang();
  const [stage, setStage] = useState<"pick" | "guests" | "email">(ui.recipient ? "pick" : "guests");
  const [calendar, setCalendar] = useState(false);
  const [today, setToday] = useState(() => amsterdamNow(new Date()).slice(0, 10));
  /** Days read so far: the first week at once, any other day when it is tapped. */
  const [days, setDays] = useState<Record<string, RoundDay>>({});
  const [problem, setProblem] = useState<"roster" | "quinbook" | null>(null);
  const [name, setName] = useState(ui.recipient?.type === "email" ? ui.recipient.name : "");
  const [email, setEmail] = useState(ui.recipient?.type === "email" ? ui.recipient.email : "");

  const load = useCallback(async (date?: string) => {
    setProblem(null);
    try {
      const r = await fetch(`/api/rounds${date ? `?date=${date}` : ""}`, { cache: "no-store" });
      if (r.status === 401) return window.location.reload();
      if (!r.ok) throw new Error(String(r.status));
      const data = (await r.json()) as RoundsResponse;
      setToday(data.today);
      if (data.rosterUnavailable) return setProblem("roster");
      setDays((d) => ({ ...d, ...Object.fromEntries(data.days.map((x) => [x.date, x])) }));
    } catch {
      setProblem("quinbook");
    }
  }, []);
  useEffect(() => {
    void load();
    if (ui.date && ui.date > addDays(amsterdamNow(new Date()).slice(0, 10), 6)) void load(ui.date);
    if (!ui.recipient) props.loadGuests();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Player counts any room takes, from Quinbook's own limits. Outside it (a group of 8): the nearest.
  const known = Object.values(days).sort((a, b) => a.date.localeCompare(b.date));
  const counts = known.flatMap((d) => d.rooms.flatMap((r) => r.slots.flatMap((x) => Object.keys(x.prices).map(Number))));
  const min = counts.length ? Math.min(...counts) : ui.players;
  const max = counts.length ? Math.max(...counts) : ui.players;
  const n = Math.min(max, Math.max(min, ui.players));
  const date = ui.date ?? known.find((d) => fits(d, n))?.date ?? today;
  const day = days[date] ?? null;
  const pickDate = (d: string) => {
    setCalendar(false);
    setUi({ ...ui, players: n, date: d });
    if (!days[d]) void load(d);
  };

  // ---- the guest's screen ----
  if (ui.offer && ui.recipient) {
    const { room, slot, newPriceCents } = ui.offer;
    const isToday = slot.start.slice(0, 10) === today;
    const ns = Object.keys(slot.prices).map(Number);
    const k = slot.prices[ui.players] ? ui.players : n;
    const p = slot.prices[k];
    const price = newPriceCents ?? p?.priceCents ?? 0;
    return (
      <div className="rd-guest" role="dialog" aria-label={room}>
        <div className="rd-col">
          <div className="rd-k">{isToday ? "One more round?" : "Come back for another one?"}</div>
          <h1>Your next game</h1>
          <section className="rd-panel rd-two">
            <div>
              <h2>{room}</h2>
              <p className="rd-when">
                {isToday ? "Today" : dayLabel(slot.start.slice(0, 10), "en")} · {time(slot.start)}
              </p>
              {isToday && <p className="mut">{inEn(Math.max(0, minutesUntil(slot.start)))}</p>}
            </div>
            <Stepper
              n={k}
              min={Math.min(...ns)}
              max={Math.max(...ns)}
              label={["players", "Fewer players", "More players"]}
              onChange={(players) => setUi({ ...ui, players, offer: { room, slot } })}
            />
          </section>
          <section className="rd-panel rd-total">
            <span>Total</span>
            <span className="amt">{p && <Price list={p.listCents} price={price} lang="en" />}</span>
          </section>
          {newPriceCents !== undefined && <p className="rd-new">The price has changed. This is the new price.</p>}
          <button
            className="rd-pillbtn gold"
            disabled={!p}
            onClick={() => props.onBook({ line: { type: "round", slotId: slot.id, start: slot.start, players: k, priceCents: price }, room, recipient: ui.recipient! })}
          >
            Book
          </button>
          <button className="rd-pillbtn" onClick={() => setUi({ ...ui, offer: null })}>
            Other time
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
    const all = (props.guests ?? []).filter((g) => g.maskedEmail && g.when !== "next");
    const groups = [
      { when: "done", title: L("Net gespeeld", "Just played") },
      { when: "now", title: L("Speelt nu", "Playing now") },
    ].map((x) => ({ ...x, list: all.filter((g) => g.when === x.when).sort((a, b) => b.start.localeCompare(a.start)) }));
    return (
      <div className="rd">
        <div className="rd-head">
          <h1>Next Game?</h1>
          <button className="rd-chip" onClick={() => setStage("email")}>
            {L("Ander e-mailadres", "Another email address")}
          </button>
        </div>
        {props.guests === null && <p className="note">{L("Groepen laden…", "Loading groups…")}</p>}
        {props.guests && !all.length && <p className="note">{L("Nog geen groep die speelt of net klaar is. Kies Ander e-mailadres.", "No group is playing or just finished yet. Choose Another email address.")}</p>}
        {groups.map(
          (x) =>
            !!x.list.length && (
              <section key={x.when}>
                <p className="rd-eye">{x.title}</p>
                <div className="rd-groups">
                  {x.list.map((g) => (
                    <button
                      key={g.ref}
                      className="rd-group"
                      onClick={() => {
                        setUi({ ...ui, recipient: { type: "guest", guest: g }, players: g.players ?? ui.players });
                        setStage("pick");
                      }}
                    >
                      <b>{g.room}</b>
                      <span>
                        {new Date(g.start).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" })} · {g.shortName}
                        {g.players ? ` · ${g.players} ${L("spelers", "players")}` : ""}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ),
        )}
      </div>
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

  // ---- pick a date and time ----
  const who = ui.recipient ? recipientLabel(ui.recipient) : null;
  const all = Array.from({ length: ROUND_MAX_DAYS + 1 }, (_, i) => addDays(today, i));
  const months = all.filter((d, i) => i === 0 || d.endsWith("-01"));
  return (
    <div className="rd">
      <div className="rd-panel rd-who">
        <div>
          <h2>{who?.name}</h2>
          <p className="mut">
            {ui.recipient?.type === "guest" ? `${ui.recipient.guest.room} · ` : ""}
            {who?.mail}
          </p>
        </div>
        <Stepper n={n} min={min} max={max} label={[L("spelers", "players"), L("Minder spelers", "Fewer players"), L("Meer spelers", "More players")]} onChange={(k) => setUi({ ...ui, players: k })} />
      </div>

      <p className="rd-eye">{L("Kies een datum en tijd", "Find a date and time")}</p>
      <div className="rd-bar">
        {months.map((m) => (
          <button key={m} className={`rd-chip up ${m.slice(0, 7) === date.slice(0, 7) ? "on" : ""}`} aria-pressed={m.slice(0, 7) === date.slice(0, 7)} onClick={() => pickDate(m)}>
            {part(m, lang, { month: "short" })}
          </button>
        ))}
        <button className="rd-chip rd-right" onClick={() => setCalendar(true)}>
          <CalendarIcon />
          {L("Kalender", "Calendar")}
        </button>
      </div>
      <DayStrip dates={all} active={date} lang={lang} today={today} empty={(d) => !!days[d] && !fits(days[d], n)} onPick={pickDate} />

      <p className="rd-eye">
        {L("Tijden op", "Available on")} <b>{longDay(date, lang)}</b>
      </p>
      {problem ? (
        <Problem
          text={
            problem === "roster"
              ? L("Rooster niet bereikbaar. Zonder rooster weten we niet of er een host is.", "Roster not available. Without it we do not know whether there is a host.")
              : L("Quinbook niet bereikbaar. Er zijn nu geen tijden te zien.", "Quinbook not available. No times to show right now.")
          }
          again={L("Opnieuw", "Retry")}
          onRetry={() => {
            void load();
            if (date > addDays(today, 6)) void load(date);
          }}
        />
      ) : !day ? (
        <p className="note" role="status">
          {L("Tijden ophalen…", "Fetching times…")}
        </p>
      ) : (
        <div className="rd-rooms">
          {day.rooms.map((r) => {
            const slots = r.slots.filter((x) => x.prices[n]);
            const why = r.empty === "full" ? L("Vol", "Full") : r.empty === "no_host" ? L("Geen host", "No host") : slots.length ? null : L(`Niet voor ${n} spelers`, `Not for ${n} players`);
            const usual = usualPrice(slots, n);
            return (
              <div key={r.iEvent} className={`rd-room ${why ? "off" : ""}`}>
                <div className="rd-rn">
                  <h2>{r.room}</h2>
                  <span>{why ?? (usual && <Price list={usual.listCents} price={usual.priceCents} lang={lang} />)}</span>
                </div>
                {!why && (
                  <div className="rd-times">
                    {slots.map((x) => {
                      const soon = date === today ? Math.max(0, minutesUntil(x.start)) : null;
                      const other = usual && x.prices[n].priceCents !== usual.priceCents;
                      return (
                        <button key={`${x.id}${x.start}`} className="rd-time" onClick={() => setUi({ ...ui, players: n, date, offer: { room: r.room, slot: x } })}>
                          {time(x.start)}
                          {other ? <small>{eur(x.prices[n].priceCents, lang)}</small> : soon !== null && soon < 120 && <small>{lang === "en" ? inEn(soon) : inNl(soon)}</small>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <button
        className="rd-pillbtn small"
        onClick={() => {
          props.loadGuests();
          setUi({ ...ui, recipient: null, date: null, offer: null });
          setStage("guests");
        }}
      >
        {L("Andere groep", "Another group")}
      </button>

      {calendar && (
        <div className="modal" role="dialog" aria-label={L("Kalender", "Calendar")} onClick={() => setCalendar(false)}>
          <div className="panel rd-calbox" onClick={(e) => e.stopPropagation()}>
            <div className="rd-cal">
              {Array.from({ length: 7 }, (_, i) => (
                <b key={i}>{part(addDays("2027-01-04", i), lang, { weekday: "short" })}</b>
              ))}
              {Array.from({ length: (asDate(today).getUTCDay() + 6) % 7 }, (_, i) => (
                <span key={`x${i}`} />
              ))}
              {all.map((d, i) => (
                <button key={d} className={`rd-cd ${d === date ? "on" : ""}`} aria-label={longDay(d, lang)} onClick={() => pickDate(d)}>
                  {Number(d.slice(8))}
                  {(i === 0 || d.endsWith("-01")) && <small>{part(d, lang, { month: "short" })}</small>}
                </button>
              ))}
            </div>
            <button className="rd-pillbtn" onClick={() => setCalendar(false)}>
              {L("Sluiten", "Close")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** All days that can be booked in one strip; the chosen day stays in the middle, arrows move a few days. */
function DayStrip({ dates, active, today, lang, empty, onPick }: { dates: string[]; active: string; today: string; lang: Lang; empty: (d: string) => boolean; onPick: (d: string) => void }) {
  const L = useL();
  const strip = useRef<HTMLDivElement | null>(null);
  const chip = useRef<HTMLButtonElement | null>(null);
  const first = useRef(true);
  useLayoutEffect(() => {
    const el = strip.current;
    const c = chip.current;
    if (!el || !c) return;
    el.scrollTo({ left: c.offsetLeft - (el.clientWidth - c.offsetWidth) / 2, behavior: first.current ? "auto" : "smooth" });
    first.current = false;
  }, [active]);
  const move = (dir: 1 | -1) => strip.current?.scrollBy({ left: dir * strip.current.clientWidth * 0.8, behavior: "smooth" });
  return (
    <div className="rd-strip">
      <button className="rd-arrow" aria-label={L("Eerdere dagen", "Earlier days")} onClick={() => move(-1)}>
        ‹
      </button>
      <div className="rd-days" ref={strip}>
        {dates.map((d) => (
          <button key={d} ref={d === active ? chip : undefined} className={`rd-day ${d === active ? "on" : ""} ${empty(d) ? "none" : ""}`} aria-pressed={d === active} onClick={() => onPick(d)}>
            <small className="up">{d === today ? L("Vandaag", "Today") : part(d, lang, { weekday: "short" })}</small>
            <b>{Number(d.slice(8))}</b>
            <small>{part(d, lang, { month: "short" })}</small>
          </button>
        ))}
      </div>
      <button className="rd-arrow" aria-label={L("Latere dagen", "Later days")} onClick={() => move(1)}>
        ›
      </button>
    </div>
  );
}

function CalendarIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4M8 14h.01M12 14h.01M16 14h.01M8 17h.01M12 17h.01" />
    </svg>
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
