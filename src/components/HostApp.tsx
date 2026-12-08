"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  HOSTS,
  LOCATIONS,
  MAX_PAYMENT_ATTEMPTS,
  ROOMS,
  VOUCHER_VALIDITY_MONTHS,
  surname,
  visibleCategories,
  type AppCategoryId,
  type Host,
  type LocationId,
} from "@/config/app";
import type { Catalogue, Product, Variant } from "@/lib/catalogue/types";
import { availableStock, productInStock } from "@/lib/catalogue/types";
import { eur, eurShort, maskEmail } from "@/lib/format";
import { TEXT, type Lang } from "@/lib/i18n";
import type { Quote, QuoteProblem } from "@/lib/order/quote";
import { useCatalogue } from "./useCatalogue";
import { CartIcon, CategoryIcon, CheckIcon, KeysIcon } from "./icons";

// The host till. One screen at a time, big tap targets, Sherlocked yellow, never green.
// Flow and look follow docs/prototype/host-app.html.

type CartLine = {
  itemId: number;
  qty: number;
  priceCents: number;
  creditCents: number | null;
  kind: "voucher" | "merch";
  label: string;
  detail: string;
};

type GuestButton = { ref: string; shortName: string; maskedEmail: string; room: string; start: string; when: "done" | "next" };
type Recipient = { type: "guest"; guest: GuestButton } | { type: "email"; email: string };
type PaidVoucher = { code: string; creditCents: number; validUntil: string | null };
type PublicSale = { id: string; status: string; attempt: number; recipient: string | null; vouchers: PaidVoucher[]; lastError: string | null };

type Step = null | "guest" | "pay" | "fail" | "done" | "repair";
type GuestStage = "mode" | "room" | "pick" | "other" | "confirm";
type Terms = { itemId: number; creditCents: number; priceCents: number; label: string; step: number };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const hm = (iso: string) => new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
const validUntilLabel = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + VOUCHER_VALIDITY_MONTHS);
  return d.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });
};
const demoCode = () => "DEMO-" + Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[(Math.random() * 32) | 0]).join("");

type Config = { hosts: Host[]; defaultLocation: LocationId; dataMode: "demo" | "live"; ordersEnabled: boolean };

function useLocation(defaultLocation: LocationId | undefined): LocationId {
  const [loc, setLoc] = useState<LocationId>("beurs");
  useEffect(() => {
    // A tablet knows where it stands: ?location=alchemist once, remembered on the device.
    const fromUrl = new URLSearchParams(window.location.search).get("location");
    try {
      if (fromUrl === "beurs" || fromUrl === "alchemist") localStorage.setItem("aftersales:location", fromUrl);
      const stored = localStorage.getItem("aftersales:location");
      if (stored === "beurs" || stored === "alchemist") return setLoc(stored);
    } catch {
      /* ignore */
    }
    if (defaultLocation) setLoc(defaultLocation);
  }, [defaultLocation]);
  return loc;
}

export default function HostApp() {
  const { catalogue, fetchedAt, error: catError, loading, refresh } = useCatalogue();
  const [config, setConfig] = useState<Config | null>(null);
  const location = useLocation(config?.defaultLocation);

  const [host, setHost] = useState<Host | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  const [view, setView] = useState<AppCategoryId | "cart">("vouchers");
  const [prod, setProd] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>(null);
  const [lang, setLang] = useState<Lang>("nl");
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLog, setChatLog] = useState<number[]>([]);
  const [showPrices, setShowPrices] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [quoteProblems, setQuoteProblems] = useState<{ quote: Quote } | null>(null);
  const [checking, setChecking] = useState(false);

  // guest picker
  const [gs, setGs] = useState<GuestStage>("mode");
  const [gmode, setGmode] = useState<"done" | "next" | "other" | null>(null);
  const [groom, setGroom] = useState<string | null>(null);
  const [guests, setGuests] = useState<GuestButton[] | null>(null);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [custom, setCustom] = useState("");

  // payment
  const [attempt, setAttempt] = useState(1);
  const [paid, setPaid] = useState<{ vouchers: PaidVoucher[]; recipient: string | null } | null>(null);
  const saleRef = useRef<{ id: string; clientSaleId: string } | null>(null);

  useEffect(() => {
    fetch("/api/config")
      .then((r) => r.json())
      .then(setConfig)
      .catch(() => setConfig({ hosts: HOSTS, defaultLocation: "beurs", dataMode: "demo", ordersEnabled: false }));
  }, []);

  const T = TEXT[lang];
  const hosts = config?.hosts ?? HOSTS;
  const cats = useMemo(() => visibleCategories(host, location), [host, location]);
  const cartCount = cart.reduce((a, l) => a + l.qty, 0);
  const cartTotal = cart.reduce((a, l) => a + l.qty * l.priceCents, 0);
  const hasVoucher = cart.some((l) => l.kind === "voucher");

  const flash = useCallback((t: string) => {
    setToast(t);
    window.setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 1600);
  }, []);

  function reset() {
    setHost(null);
    setLetter(null);
    setView("vouchers");
    setProd(null);
    setCart([]);
    setTerms(null);
    setAgreed(false);
    setStep(null);
    setLang("nl");
    setChatOpen(false);
    setChatLog([]);
    setShowPrices(false);
    setConfirmOut(false);
    setQuoteProblems(null);
    setRecipient(null);
    setCustom("");
    setPaid(null);
    setAttempt(1);
    saleRef.current = null;
  }

  function add(line: Omit<CartLine, "qty">) {
    setCart((c) => {
      const f = c.find((l) => l.itemId === line.itemId);
      return f ? c.map((l) => (l === f ? { ...l, qty: l.qty + 1 } : l)) : [...c, { ...line, qty: 1 }];
    });
    setQuoteProblems(null);
    flash(`${line.label} toegevoegd`);
  }

  function chooseVoucher(p: Product) {
    const v = p.variants[0];
    const credit = v.creditCents ?? 0;
    const label = p.category === "test" ? `${p.name} ${eurShort(credit)}` : `Voucher ${eurShort(credit)}`;
    const line = { itemId: v.itemId, priceCents: v.priceCents, creditCents: credit, kind: "voucher" as const, label, detail: `Tegoed ${eurShort(credit)}, voorwaarden akkoord` };
    // Terms once per cart: after the guest agreed, further vouchers go straight in.
    if (agreed && hasVoucher) return add(line);
    setTerms({ itemId: v.itemId, creditCents: credit, priceCents: v.priceCents, label, step: 0 });
  }

  function chooseMerch(p: Product, v?: Variant) {
    if (!v) {
      if (p.sized) return setProd(p.id);
      v = p.variants[0];
    }
    add({
      itemId: v.itemId,
      priceCents: v.priceCents,
      creditCents: null,
      kind: "merch",
      label: v.size ? `${p.name} · ${v.size}` : p.name,
      detail: p.subtitle ?? "",
    });
    setProd(null);
  }

  // Re-check price and stock on the server right before payment.
  async function checkout() {
    setChecking(true);
    try {
      const res = await fetch("/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostId: host?.id, lines: cart.map((l) => ({ itemId: l.itemId, qty: l.qty, priceCents: l.priceCents })) }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const quote = (await res.json()) as Quote;
      if (!quote.ok) return setQuoteProblems({ quote });
      setQuoteProblems(null);
      if (hasVoucher) {
        setGs("mode");
        setGmode(null);
        setGroom(null);
        setRecipient(null);
        setStep("guest");
        fetch("/api/guests")
          .then((r) => r.json())
          .then((d) => setGuests(d.guests ?? []))
          .catch(() => setGuests([]));
      } else startPayment();
    } catch {
      flash("Geen verbinding. Probeer het opnieuw.");
    } finally {
      setChecking(false);
    }
  }

  function applyQuote(quote: Quote) {
    // Take the server's prices; drop or cap lines that are not available.
    setCart((c) =>
      c.flatMap((l) => {
        const probs = quote.problems.filter((p) => p.itemId === l.itemId);
        if (probs.some((p) => p.reason === "not_found" || p.reason === "out_of_stock" || p.reason === "not_allowed")) return [];
        let next = { ...l };
        for (const p of probs) {
          if (p.reason === "price_changed") next = { ...next, priceCents: p.priceCents };
          if (p.reason === "insufficient_stock") next = { ...next, qty: p.available };
        }
        return [next];
      }),
    );
    setQuoteProblems(null);
  }

  // ---- payment ----
  function startPayment() {
    setAttempt(1);
    setStep("pay");
    saleRef.current = null;
    if (config?.ordersEnabled) void startLiveSale();
  }

  async function startLiveSale() {
    const clientSaleId = saleRef.current?.clientSaleId ?? crypto.randomUUID();
    const body = {
      clientSaleId,
      hostId: host!.id,
      location,
      lines: cart.map((l) => ({ itemId: l.itemId, qty: l.qty, priceCents: l.priceCents })),
      recipient: recipient ? (recipient.type === "guest" ? { type: "guest", guestRef: recipient.guest.ref } : { type: "email", email: recipient.email }) : undefined,
    };
    try {
      const res = await fetch("/api/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        flash("Afrekenen lukt niet. Probeer opnieuw.");
        setStep(null);
        setView("cart");
        return;
      }
      saleRef.current = { id: data.sale.id, clientSaleId };
      pollSale(data.sale.id);
    } catch {
      flash("Geen verbinding met de server.");
      setStep(null);
      setView("cart");
    }
  }

  function pollSale(id: string) {
    const tick = async () => {
      if (saleRef.current?.id !== id) return;
      try {
        const res = await fetch(`/api/sales/${id}`, { cache: "no-store" });
        const { sale } = (await res.json()) as { sale: PublicSale };
        setAttempt(sale.attempt);
        if (sale.status === "booked" && (!hasVoucher || sale.vouchers.length)) return finishPaid(sale.vouchers, sale.recipient);
        if (sale.status === "failed") return setStep("fail");
        if (sale.status === "needs_repair") return setStep("repair");
      } catch {
        /* keep polling */
      }
      window.setTimeout(tick, 2000);
    };
    window.setTimeout(tick, 1500);
  }

  function finishPaid(vouchers: PaidVoucher[], to: string | null) {
    setPaid({ vouchers, recipient: to });
    setStep("done");
  }

  function simulatePaid() {
    const vouchers = cart
      .filter((l) => l.kind === "voucher")
      .flatMap((l) => Array.from({ length: l.qty }, () => ({ code: demoCode(), creditCents: l.creditCents ?? 0, validUntil: null })));
    const to = recipient ? (recipient.type === "guest" ? recipient.guest.maskedEmail : maskEmail(recipient.email)) : null;
    finishPaid(vouchers, to);
  }

  function simulateDeclined() {
    // Auto-retry: the amount goes back on the reader, up to MAX_PAYMENT_ATTEMPTS.
    if (attempt >= MAX_PAYMENT_ATTEMPTS) return setStep("fail");
    setAttempt((a) => a + 1);
  }

  async function cancelPayment() {
    const s = saleRef.current;
    if (s && config?.ordersEnabled) {
      try {
        await fetch(`/api/sales/${s.id}/cancel`, { method: "POST" });
      } catch {
        /* the poll shows the final state */
      }
    }
    saleRef.current = null;
    setStep(null);
    setView("cart");
    setAttempt(1);
  }

  // ---- render ----
  if (!host) {
    return (
      <Login
        hosts={hosts}
        letter={letter}
        setLetter={setLetter}
        onHost={(h) => setHost(h)}
        catalogueInfo={{ fetchedAt, loading, error: catError, source: catalogue?.source ?? null, refresh }}
        location={location}
        dataMode={config?.dataMode ?? null}
      />
    );
  }

  let body: React.ReactNode;
  if (!catalogue) body = <div className="center"><div><h1>Catalogus laden…</h1>{catError && <p className="note">Kon de catalogus niet laden ({catError}).</p>}<button className="ghost" onClick={refresh}>Opnieuw</button></div></div>;
  else if (step === "guest")
    body = (
      <GuestStep
        stage={gs}
        setStage={setGs}
        mode={gmode}
        setMode={setGmode}
        room={groom}
        setRoom={setGroom}
        guests={guests}
        recipient={recipient}
        setRecipient={setRecipient}
        custom={custom}
        setCustom={setCustom}
        cart={cart}
        total={cartTotal}
        onBack={() => {
          setStep(null);
          setView("cart");
        }}
        onPay={startPayment}
      />
    );
  else if (step === "pay") body = <PayStep total={cartTotal} attempt={attempt} simulate={!config?.ordersEnabled} onPaid={simulatePaid} onDeclined={simulateDeclined} onCancel={cancelPayment} />;
  else if (step === "fail") body = <FailStep onRetry={startPayment} onBack={cancelPayment} />;
  else if (step === "repair") body = <RepairStep onDone={reset} />;
  else if (step === "done") body = <DoneStep paid={paid} host={host} onDone={reset} />;
  else if (terms)
    body = (
      <TermsStep
        terms={terms}
        T={T}
        lang={lang}
        setLang={setLang}
        onNext={() => setTerms({ ...terms, step: terms.step + 1 })}
        onBack={() => setTerms(null)}
        onAgree={() => {
          setTerms(null);
          setAgreed(true);
          setChatOpen(false);
          add({ itemId: terms.itemId, priceCents: terms.priceCents, creditCents: terms.creditCents, kind: "voucher", label: terms.label, detail: `Tegoed ${eurShort(terms.creditCents)}, voorwaarden akkoord` });
        }}
      />
    );
  else if (view === "cart")
    body = (
      <CartView
        cart={cart}
        setCart={(c) => {
          setCart(c);
          setQuoteProblems(null);
          if (!c.some((l) => l.kind === "voucher")) setAgreed(false);
        }}
        total={cartTotal}
        hasVoucher={hasVoucher}
        problems={quoteProblems?.quote ?? null}
        onApply={applyQuote}
        onCheckout={checkout}
        checking={checking}
        goVouchers={() => setView("vouchers")}
      />
    );
  else if (view === "vouchers") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={chooseVoucher} category="vouchers" />;
  else if (view === "test") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={(p) => (p.kind === "voucher" ? chooseVoucher(p) : chooseMerch(p))} category="test" />;
  else body = <ProductsView catalogue={catalogue} category={view} prod={prod} setProd={setProd} onChoose={(p, v) => (p.kind === "voucher" ? chooseVoucher(p) : chooseMerch(p, v))} />;

  const showChat = !step && (terms || view === "vouchers");

  return (
    <>
      <div className="app">
        <nav className="rail">
          <div className="who">
            <small>Ingelogd · {LOCATIONS[location].name}</small>
            <b>{host.name}</b>
          </div>
          {cats.map((c) => (
            <button
              key={c.id}
              className={`nav ${view === c.id && !step && !terms ? "on" : ""}`}
              onClick={() => {
                setView(c.id);
                setProd(null);
                setStep(null);
                setTerms(null);
                setChatOpen(false);
              }}
            >
              <CategoryIcon id={c.id} />
              {c.name}
            </button>
          ))}
          <button
            className={`cartbtn ${cartCount ? "has" : ""}`}
            onClick={() => {
              setView("cart");
              setProd(null);
              setStep(null);
              setTerms(null);
            }}
          >
            <small>
              <CartIcon /> Winkelwagen
            </small>
            <b>{cartCount ? `${cartCount} × · ${eur(cartTotal)}` : "Leeg"}</b>
          </button>
          <button className="out" onClick={() => (cart.length && !step ? setConfirmOut(true) : reset())}>
            Uitloggen
          </button>
        </nav>
        <main className="main">{body}</main>
      </div>
      {showChat && <Chat T={T} open={chatOpen} setOpen={setChatOpen} log={chatLog} setLog={setChatLog} />}
      {showPrices && catalogue && <PricesModal catalogue={catalogue} T={T} onClose={() => setShowPrices(false)} />}
      {confirmOut && (
        <div className="modal">
          <div className="panel">
            <h2>Weet je zeker dat je wilt uitloggen?</h2>
            <p>
              De bestaande bestelling ({cartCount} × · {eur(cartTotal)}) gaat verlopen.
            </p>
            <div className="row">
              <button className="ghost" onClick={() => setConfirmOut(false)}>
                Nee, blijven
              </button>
              <button className="go" onClick={reset}>
                Ja, uitloggen
              </button>
            </div>
          </div>
        </div>
      )}
      <div className={`toast ${toast ? "show" : ""}`} role="status">
        {toast}
      </div>
    </>
  );
}

// ---------------------------------------------------------------------------

function Login(props: {
  hosts: Host[];
  letter: string | null;
  setLetter: (l: string | null) => void;
  onHost: (h: Host) => void;
  catalogueInfo: { fetchedAt: number | null; loading: boolean; error: string | null; source: string | null; refresh: () => void };
  location: LocationId;
  dataMode: string | null;
}) {
  const { hosts, letter, setLetter, onHost, catalogueInfo: ci } = props;
  const have = new Set(hosts.map((h) => surname(h.name)[0].toUpperCase()));
  const footer = (
    <p className="note" style={{ marginTop: 28 }}>
      {LOCATIONS[props.location].name} · catalogus {(ci.source ?? props.dataMode) === "demo" ? "DEMO" : (ci.source ?? props.dataMode) === "live" ? "Quinbook" : "…"}
      {ci.fetchedAt ? `, bijgewerkt ${new Date(ci.fetchedAt).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}
      {ci.error ? ` · fout: ${ci.error}` : ""}{" "}
      <button className="linkbtn" onClick={ci.refresh} disabled={ci.loading}>
        {ci.loading ? "laden…" : "vernieuwen"}
      </button>
    </p>
  );
  if (!letter) {
    return (
      <div className="login">
        <KeysIcon />
        <h1>Wie verkoopt?</h1>
        <p className="note">Tik de eerste letter van je achternaam</p>
        <div className="letters">
          {"ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").map((l) => (
            <button key={l} disabled={!have.has(l)} onClick={() => setLetter(l)}>
              {l}
            </button>
          ))}
        </div>
        {footer}
      </div>
    );
  }
  const list = hosts.filter((h) => surname(h.name)[0].toUpperCase() === letter);
  return (
    <div className="login">
      <KeysIcon />
      <h1>{letter}</h1>
      <div className="names">
        {list.map((h) => (
          <button key={h.id} onClick={() => onHost(h)}>
            {h.name}
          </button>
        ))}
      </div>
      <p style={{ marginTop: 24 }}>
        <button className="back" onClick={() => setLetter(null)}>
          Andere letter
        </button>
      </p>
    </div>
  );
}

function LangSwitch({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="lang">
      {(["nl", "en"] as Lang[]).map((l) => (
        <button key={l} className={lang === l ? "on" : ""} onClick={() => setLang(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  );
}

type TT = (typeof TEXT)["nl"];

function VouchersView(props: { catalogue: Catalogue; T: TT; lang: Lang; setLang: (l: Lang) => void; onPrices: () => void; onChoose: (p: Product) => void; category: "vouchers" | "test" }) {
  const { catalogue, T, lang } = props;
  const items = catalogue.products.filter((p) => p.category === props.category);
  const test = props.category === "test";
  return (
    <>
      <div className="top">
        <div>
          <h1>{test ? "Test" : T.vouchers}</h1>
          <p className="note">{test ? "Alleen voor het testaccount. Echte betaling, daarna terugbetalen." : T.vouchersSub}</p>
        </div>
        {!test && (
          <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="ghost" style={{ minHeight: 48 }} onClick={props.onPrices}>
              {T.roomPrices}
            </button>
            <LangSwitch lang={lang} setLang={props.setLang} />
          </div>
        )}
      </div>
      {!items.length && <Empty category={props.category} warnings={catalogue.warnings} />}
      <div className="grid vgrid">
        {items.map((p) => {
          const v = p.variants[0];
          const credit = v.creditCents ?? 0;
          const pct = credit > 0 ? Math.round((1 - v.priceCents / credit) * 100) : 0;
          return (
            <button key={p.id} className="tile vt" onClick={() => props.onChoose(p)}>
              {test ? <span className="badge">TEST</span> : pct > 0 && <span className="badge">−{pct}%</span>}
              <span className="sub">{test ? `${p.name} · ${T.credit.toLowerCase()}` : T.credit}</span>
              <span className="amt">{eurShort(credit, lang)}</span>
              <span className="price">
                {T.pay} {eur(v.priceCents, lang)}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function Empty({ category, warnings }: { category: string; warnings: string[] }) {
  const w = warnings.find((x) => x.toLowerCase().includes(`"${category}"`) || x.toLowerCase().includes(category));
  return (
    <div className="panel" style={{ maxWidth: 620, marginBottom: 16 }}>
      <p style={{ margin: 0 }}>Nog geen items in deze categorie.</p>
      {w && <p className="note" style={{ margin: "8px 0 0" }}>{w}</p>}
    </div>
  );
}

function TermsStep(props: { terms: Terms; T: TT; lang: Lang; setLang: (l: Lang) => void; onNext: () => void; onBack: () => void; onAgree: () => void }) {
  const { terms, T, lang } = props;
  const n = Math.min(terms.step + 1, 3);
  const credit = eurShort(terms.creditCents, lang);
  const pct = terms.creditCents > 0 ? Math.round((1 - terms.priceCents / terms.creditCents) * 100) : 0;
  return (
    <div className="terms">
      <div className="top">
        <button className="back" onClick={props.onBack}>
          {T.back}
        </button>
        <LangSwitch lang={lang} setLang={props.setLang} />
      </div>
      <h1>{T.termsTitle(credit)}</h1>
      <div className="offer">
        <span className="amt">{eur(terms.priceCents, lang)}</span>
        <s>{credit}</s>
        {pct > 0 && <span className="badge static">−{pct}%</span>}
      </div>
      <ol className="steps">
        {T.terms.slice(0, n).map((f, i) => (
          <li key={i} className={`${i < terms.step ? "done" : ""} ${i === terms.step ? "new" : ""}`}>
            <span className="n">{i < terms.step ? <CheckIcon size={22} /> : i + 1}</span>
            <div dangerouslySetInnerHTML={{ __html: f(credit, VOUCHER_VALIDITY_MONTHS / 12) }} />
            {i === terms.step ? (
              <button className="go" style={{ minHeight: 52, fontSize: 17 }} onClick={props.onNext}>
                {T.clear}
              </button>
            ) : (
              <span />
            )}
          </li>
        ))}
      </ol>
      {terms.step >= 3 && (
        <div className="deal">
          <p>{T.deal}</p>
          <button className="go" style={{ minHeight: 68, fontSize: 21 }} onClick={props.onAgree}>
            {T.agree}
          </button>
        </div>
      )}
    </div>
  );
}

function Swatch({ p }: { p: Product }) {
  if (p.imageUrl) {
    // Plain <img>: product photos come straight from cdn.quinbook.com and are cached by the service worker.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className="pimg" src={p.imageUrl} alt="" loading="lazy" />;
  }
  return <div className="sw">SHERLOCKED</div>;
}

function ProductsView(props: { catalogue: Catalogue; category: AppCategoryId; prod: string | null; setProd: (id: string | null) => void; onChoose: (p: Product, v?: Variant) => void }) {
  const { catalogue, category, prod } = props;
  const catName = { vouchers: "Vouchers", clothing: "Clothing", home: "Home", specials: "Specials", test: "Test" }[category];
  const product = prod ? catalogue.products.find((p) => p.id === prod) : null;
  if (product) {
    return (
      <>
        <div className="top">
          <div>
            <button className="back" onClick={() => props.setProd(null)}>
              ‹ Terug naar {catName}
            </button>
            <h1 style={{ marginTop: 16 }}>{product.name}</h1>
            <p className="note">
              {product.subtitle ? `${product.subtitle} · ` : ""}
              {eur(Math.min(...product.variants.map((v) => v.priceCents)))}
            </p>
          </div>
        </div>
        <p className="note">Kies een maat. Grijze maten zijn op.</p>
        <div className="sizes">
          {product.variants.map((v) => {
            const n = availableStock(v);
            return (
              <button key={v.itemId} className="size" disabled={n <= 0} onClick={() => props.onChoose(product, v)}>
                {v.size}
                <small>{n <= 0 ? "op" : Number.isFinite(n) ? `${n} op voorraad` : "beschikbaar"}</small>
              </button>
            );
          })}
        </div>
      </>
    );
  }
  const items = catalogue.products.filter((p) => p.category === category);
  return (
    <>
      <div className="top">
        <div>
          <h1>{catName}</h1>
          <p className="note">{category === "specials" ? "Alleen in de Alchemist-shop." : "Vaste prijzen, geen korting."}</p>
        </div>
      </div>
      {!items.length && <Empty category={category} warnings={catalogue.warnings} />}
      <div className="grid">
        {items.map((p) => {
          const inStock = productInStock(p);
          const total = p.variants.reduce((a, v) => a + availableStock(v), 0);
          const min = Math.min(...p.variants.map((v) => v.priceCents));
          const stockLabel = !inStock ? "· op" : p.sized ? `· ${p.variants.length} maten` : Number.isFinite(total) ? `· ${total} op voorraad` : "";
          return (
            <button key={p.id} className="tile" disabled={!inStock} onClick={() => props.onChoose(p)}>
              <Swatch p={p} />
              <span>
                <b>{p.name}</b>
                {p.subtitle && (
                  <>
                    <br />
                    <span className="sub">{p.subtitle}</span>
                  </>
                )}
              </span>
              <span className="price">
                {eur(min)} <span className="sub">{stockLabel}</span>
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

function problemText(p: QuoteProblem): string {
  switch (p.reason) {
    case "price_changed":
      return `prijs is nu ${eur(p.priceCents)}`;
    case "out_of_stock":
      return "is op";
    case "insufficient_stock":
      return `nog maar ${p.available} op voorraad`;
    case "not_found":
      return "bestaat niet meer in Quinbook";
    case "not_allowed":
      return "alleen voor het testaccount";
    case "invalid_qty":
      return "ongeldig aantal";
  }
}

function CartView(props: {
  cart: CartLine[];
  setCart: (c: CartLine[]) => void;
  total: number;
  hasVoucher: boolean;
  problems: Quote | null;
  onApply: (q: Quote) => void;
  onCheckout: () => void;
  checking: boolean;
  goVouchers: () => void;
}) {
  const { cart, setCart, problems } = props;
  if (!cart.length)
    return (
      <>
        <div className="top">
          <h1>Winkelwagen</h1>
        </div>
        <div className="panel">
          <p>Nog niets gekozen.</p>
          <button className="ghost" onClick={props.goVouchers}>
            Naar vouchers
          </button>
        </div>
      </>
    );
  const label = (id: number) => cart.find((l) => l.itemId === id)?.label ?? `#${id}`;
  return (
    <>
      <div className="top">
        <h1>Winkelwagen</h1>
        <button className="rm" onClick={() => setCart([])}>
          Alles leegmaken
        </button>
      </div>
      {problems && (
        <div className="panel warn" role="alert" style={{ marginBottom: 16 }}>
          <b>Even checken: Quinbook zegt iets anders</b>
          <ul>
            {problems.problems.map((p, i) => (
              <li key={i}>
                {label(p.itemId)}: {problemText(p)}
              </li>
            ))}
            {problems.errors.includes("below_card_minimum") && <li>Totaal is onder € 1,00: SumUp weigert dat.</li>}
          </ul>
          <button className="go" onClick={() => props.onApply(problems)}>
            Winkelwagen bijwerken
          </button>
        </div>
      )}
      <div className="panel">
        {cart.map((l, i) => (
          <div className="line" key={l.itemId}>
            <div>
              <b>{l.label}</b>
              <br />
              <span className="note">{l.detail}</span>
            </div>
            <div className="qty">
              <button className="qb" aria-label="Minder" onClick={() => setCart(l.qty <= 1 ? cart.filter((_, j) => j !== i) : cart.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)))}>
                −
              </button>
              <b>{l.qty}</b>
              <button className="qb" aria-label="Meer" onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>
                +
              </button>
            </div>
            <b className="lp">{eur(l.qty * l.priceCents)}</b>
            <button className="rm" onClick={() => setCart(cart.filter((_, j) => j !== i))}>
              Verwijder
            </button>
          </div>
        ))}
        <div className="tot">
          <div>
            <span className="note">Totaal</span>
            <div className="amt">{eur(props.total)}</div>
          </div>
          <button className="go" onClick={props.onCheckout} disabled={props.checking}>
            {props.checking ? "Controleren…" : props.hasVoucher ? "Gast kiezen" : "Afrekenen"}
          </button>
        </div>
      </div>
    </>
  );
}

function GuestStep(props: {
  stage: GuestStage;
  setStage: (s: GuestStage) => void;
  mode: "done" | "next" | "other" | null;
  setMode: (m: "done" | "next" | "other" | null) => void;
  room: string | null;
  setRoom: (r: string | null) => void;
  guests: GuestButton[] | null;
  recipient: Recipient | null;
  setRecipient: (r: Recipient | null) => void;
  custom: string;
  setCustom: (s: string) => void;
  cart: CartLine[];
  total: number;
  onBack: () => void;
  onPay: () => void;
}) {
  const { stage, mode, room, guests, recipient } = props;
  const MODES = { done: ["Net klaar", "Speler die net uit een kamer komt"], next: ["Begint straks", "Speler die zo gaat spelen"], other: ["Ander e-mailadres", "Nieuw adres invoeren"] } as const;
  const crumbs = [stage !== "mode" && mode ? MODES[mode][0] : "", room && (stage === "pick" || (stage === "confirm" && recipient?.type === "guest")) ? room : ""].filter(Boolean).join(" › ");

  const pickMode = (m: "done" | "next" | "other") => {
    props.setMode(m);
    props.setRecipient(null);
    props.setStage(m === "other" ? "other" : "room");
  };
  const back = () => {
    const prev: Record<GuestStage, GuestStage | null> = { mode: null, room: "mode", other: "mode", pick: "room", confirm: recipient?.type === "guest" ? "pick" : "other" };
    const b = prev[stage];
    if (!b) props.onBack();
    else props.setStage(b);
  };

  let body: React.ReactNode = null;
  if (stage === "mode")
    body = (
      <div className="choices">
        {(Object.keys(MODES) as (keyof typeof MODES)[]).map((k) => (
          <button key={k} className="tile choice" onClick={() => pickMode(k)}>
            <b>{MODES[k][0]}</b>
            <span className="sub">{MODES[k][1]}</span>
          </button>
        ))}
      </div>
    );
  if (stage === "room")
    body = (
      <>
        <p className="note">Uit welke kamer?</p>
        {guests === null && <p className="note">Gasten laden…</p>}
        <div className="choices four">
          {ROOMS.map((r) => {
            const x = guests?.find((g) => g.room === r && g.when === mode);
            return (
              <button
                key={r}
                className="tile choice"
                disabled={!x}
                onClick={() => {
                  props.setRoom(r);
                  props.setStage("pick");
                }}
              >
                <b>{r}</b>
                <span className="sub">{x ? `${mode === "done" ? "Gestart" : "Begint"} ${hm(x.start)}` : "Geen boeking"}</span>
              </button>
            );
          })}
        </div>
        {guests !== null && !guests.length && (
          <p className="note">
            Geen gastenlijst beschikbaar. Kies{" "}
            <button className="linkbtn" onClick={() => pickMode("other")}>
              ander e-mailadres
            </button>
            .
          </p>
        )}
      </>
    );
  if (stage === "pick") {
    const list = (guests ?? []).filter((g) => g.room === room && g.when === mode);
    body = (
      <>
        <p className="note">Is dit de gast?</p>
        {list.map((g) => (
          <button
            key={g.ref}
            className="guest"
            onClick={() => {
              props.setRecipient({ type: "guest", guest: g });
              props.setCustom("");
              props.setStage("confirm");
            }}
          >
            <span className="t">{hm(g.start)}</span>
            <span>
              <b>{g.shortName}</b>
              <br />
              <span className="e">{g.maskedEmail}</span>
            </span>
            <span className="tag">Kies</span>
          </button>
        ))}
        <p className="note">
          Niet de goede persoon? Kies{" "}
          <button className="linkbtn" onClick={() => pickMode("other")}>
            ander e-mailadres
          </button>
          .
        </p>
      </>
    );
  }
  if (stage === "other") {
    const valid = EMAIL_RE.test(props.custom);
    body = (
      <div className="panel" style={{ maxWidth: 560 }}>
        <label htmlFor="custom" className="note">
          E-mailadres van de gast
        </label>
        <input
          type="email"
          id="custom"
          autoComplete="off"
          inputMode="email"
          value={props.custom}
          placeholder="naam@voorbeeld.nl"
          onChange={(e) => props.setCustom(e.target.value.trim())}
        />
        <div className="tot">
          <span className="note">Laat de gast het zelf typen of controleren</span>
          <button
            className="go"
            disabled={!valid}
            onClick={() => {
              props.setRecipient({ type: "email", email: props.custom });
              props.setStage("confirm");
            }}
          >
            Verder
          </button>
        </div>
      </div>
    );
  }
  if (stage === "confirm" && recipient) {
    body = (
      <div className="panel" style={{ maxWidth: 620 }}>
        <span className="note">Voucher gaat naar</span>
        <h2 style={{ margin: "6px 0" }}>{recipient.type === "guest" ? recipient.guest.shortName : "Nieuw adres"}</h2>
        <p className="e" style={{ margin: "0 0 14px" }}>
          {recipient.type === "guest" ? recipient.guest.maskedEmail : maskEmail(recipient.email)}
        </p>
        {props.cart.map((l) => (
          <div key={l.itemId} className="line two-col">
            <span>
              {l.qty} × {l.label}
            </span>
            <b>{eur(l.qty * l.priceCents)}</b>
          </div>
        ))}
        <div className="tot">
          <div>
            <span className="note">Te betalen</span>
            <div className="amt">{eur(props.total)}</div>
          </div>
          <button className="go" onClick={props.onPay}>
            Afrekenen
          </button>
        </div>
        <p className="note">Quinbook mailt de voucher naar dit adres.</p>
      </div>
    );
  }
  return (
    <>
      <div className="top">
        <div>
          <button className="back" onClick={back}>
            ‹ Terug
          </button>
          <h1 style={{ marginTop: 16 }}>{stage === "confirm" ? "Klopt dit?" : "Wie krijgt de voucher?"}</h1>
          {crumbs && <p className="note">{crumbs}</p>}
        </div>
      </div>
      {body}
    </>
  );
}

function PayStep(props: { total: number; attempt: number; simulate: boolean; onPaid: () => void; onDeclined: () => void; onCancel: () => void }) {
  const retry = props.attempt > 1;
  return (
    <div className="center">
      <div>
        <div className="solo">
          <i>{eur(props.total)}</i>
        </div>
        {retry && (
          <div className="retry">
            Geweigerd. Poging {props.attempt} van {MAX_PAYMENT_ATTEMPTS}: het bedrag staat weer op de Solo.
          </div>
        )}
        <h1>{retry ? "Probeer het nog een keer" : "Laat de gast pinnen"}</h1>
        <p className="note">
          {retry
            ? "Tip: steek de pas in de chipsleuf en toets de pincode, of gebruik een andere pas of telefoon."
            : "Bedrag staat op de SumUp Solo. Dit scherm springt vanzelf door."}
        </p>
        <p className="actions">
          {props.simulate && (
            <>
              <button className="go" onClick={props.onPaid}>
                Simuleer: betaald
              </button>
              <button className="ghost" onClick={props.onDeclined}>
                Simuleer: geweigerd
              </button>
            </>
          )}
          <button className="ghost" onClick={props.onCancel}>
            Annuleer
          </button>
        </p>
        {props.simulate && <p className="note">Simulatie: betalen staat uit (ORDERS_ENABLED). Er gaat geen bedrag naar de Solo.</p>}
      </div>
    </div>
  );
}

function FailStep({ onRetry, onBack }: { onRetry: () => void; onBack: () => void }) {
  return (
    <div className="center">
      <div>
        <h1 className="bad">{MAX_PAYMENT_ATTEMPTS} keer geweigerd</h1>
        <p className="note">Er is niets afgeschreven, niets geboekt en geen voucher gemaakt. De winkelwagen staat er nog.</p>
        <p className="note">Vraag om een andere pas of telefoon, of laat de gast later terugkomen.</p>
        <p className="actions">
          <button className="go" onClick={onRetry}>
            Nieuwe ronde starten
          </button>
          <button className="ghost" onClick={onBack}>
            Terug naar winkelwagen
          </button>
        </p>
      </div>
    </div>
  );
}

function RepairStep({ onDone }: { onDone: () => void }) {
  return (
    <div className="center">
      <div>
        <h1 className="bad">Betaald, maar niet geboekt</h1>
        <p className="note">De gast heeft betaald, maar Quinbook nam de bestelling niet aan. Niet opnieuw laten betalen.</p>
        <p className="note">De verkoop staat gemarkeerd voor de manager, die hem handmatig afmaakt.</p>
        <p className="actions">
          <button className="go" onClick={onDone}>
            Begrepen, uitloggen
          </button>
        </p>
      </div>
    </div>
  );
}

function DoneStep({ paid, host, onDone }: { paid: { vouchers: PaidVoucher[]; recipient: string | null } | null; host: Host; onDone: () => void }) {
  const vouchers = paid?.vouchers ?? [];
  return (
    <div className="center">
      <div>
        <div className="okmark">
          <CheckIcon size={52} />
        </div>
        <h1>Betaald</h1>
        {vouchers.length ? (
          <>
            <p className="note">Vouchercode{vouchers.length > 1 ? "s" : ""}, voor als de gast hem op een kaartje wil:</p>
            <div className="codes">
              {vouchers.map((v) => (
                <div className="vcard" key={v.code}>
                  <span className="code">{v.code}</span>
                  <div className="vmeta">
                    <span>
                      <small>Waarde</small>
                      <b>{eurShort(v.creditCents)}</b>
                    </span>
                    <span>
                      <small>Geldig t/m</small>
                      <b>{v.validUntil ? new Date(v.validUntil).toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" }) : validUntilLabel()}</b>
                    </span>
                  </div>
                </div>
              ))}
            </div>
            {paid?.recipient && <p className="note">Quinbook mailt de voucher naar {paid.recipient}</p>}
          </>
        ) : (
          <p className="note">Order geboekt in Quinbook, voorraad bijgewerkt.</p>
        )}
        <p className="note">Verkoop op naam van {host.name}.</p>
        <p className="actions">
          <button className="go" onClick={onDone}>
            Klaar, uitloggen
          </button>
        </p>
      </div>
    </div>
  );
}

function Chat(props: { T: TT; open: boolean; setOpen: (o: boolean) => void; log: number[]; setLog: (l: number[]) => void }) {
  const { T } = props;
  const logRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
  }, [props.log]);
  if (!props.open)
    return (
      <button className="chatfab" onClick={() => props.setOpen(true)}>
        {T.questions}
      </button>
    );
  return (
    <>
      <div className="chat">
        <div className="log" ref={logRef}>
          <div className="bub a">{T.chatHi}</div>
          {props.log.map((i, k) => (
            <div key={k} style={{ display: "contents" }}>
              <div className="bub q">{T.faq[i][0]}</div>
              <div className="bub a">{T.faq[i][1]}</div>
            </div>
          ))}
        </div>
        <div className="chips">
          {T.faq.map((f, i) => (
            <button key={i} onClick={() => props.setLog([...props.log, i])}>
              {f[0]}
            </button>
          ))}
        </div>
        <div className="foot">{T.chatOther}</div>
      </div>
      <button className="chatfab" aria-label={T.close} onClick={() => props.setOpen(false)}>
        ✕
      </button>
    </>
  );
}

function PricesModal({ catalogue, T, onClose }: { catalogue: Catalogue; T: TT; onClose: () => void }) {
  const rooms = ROOMS.map((r) => ({ room: r, rows: catalogue.roomPrices.filter((x) => x.room === r) }));
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="panel ptab">
        <div className="phead">
          <div>
            <h2>{T.roomPricesTitle}</h2>
            <p className="note" style={{ margin: "6px 0 0" }}>
              {T.roomPricesSub}
            </p>
          </div>
          <button className="ghost" style={{ minHeight: 44 }} onClick={onClose}>
            {T.close}
          </button>
        </div>
        <div className="tscroll">
          <table>
            <thead>
              <tr>
                <th>{T.room}</th>
                <th>{T.players}</th>
                <th>{T.weekdays}</th>
                <th>{T.allDays}</th>
              </tr>
            </thead>
            <tbody>
              {rooms.flatMap(({ room, rows }) =>
                (rows.length ? rows : [{ room, players: "–", weekdaysCents: null, allDaysCents: null }]).map((x, i) => (
                  <tr key={`${room}-${x.players}`} className={i === 0 ? "first" : ""}>
                    <td>{i === 0 ? room : ""}</td>
                    <td>{x.players}</td>
                    <td>{x.weekdaysCents !== null ? eurShort(x.weekdaysCents) : T.tba}</td>
                    <td>{x.allDaysCents !== null ? eurShort(x.allDaysCents) : T.tba}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
