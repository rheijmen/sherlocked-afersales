"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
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
import { availableStock, findVariantBySku, productInStock } from "@/lib/catalogue/types";
import { parseScanCode } from "@/lib/scan";
import dynamic from "next/dynamic";
import { isSize } from "@/lib/catalogue/build";
import { bookingsFor, eur, eurShort, maskEmail, shortDeviceName, titleLines } from "@/lib/format";
import { TEXT, type Lang } from "@/lib/i18n";
import type { Quote, QuoteProblem } from "@/lib/order/quote";
import { resolveRoomBounds, type BookingInfo, type PlayersQuote } from "@/lib/players";
import { useCatalogue } from "./useCatalogue";
import { LiveLoader } from "./LiveLoader";
import { AppFooter, AppMenu } from "./AppFooter";
import { applyTheme, loadHostPrefs, saveHostPrefs, type Theme } from "@/lib/host-prefs";
import { setAppBusy } from "./ServiceWorker";
import { CartIcon, CategoryIcon, CheckIcon, EuroIcon, PickupIcon, ScanIcon } from "./icons";

// Loaded only when a host taps Scan: keeps the ZXing decoder out of the first page load.
const Scanner = dynamic(() => import("./Scanner"), { ssr: false });

// The host till. One screen at a time, big tap targets, Sherlocked yellow, never green.
// Flow and look follow docs/prototype/host-app.html.

type CartLine = {
  /** "item:<id>" or "players:<bookingRef>", same as lineKey() on the server. */
  key: string;
  /** Quinbook iStockItem; 0 for players lines. */
  itemId: number;
  /** Players lines only. */
  players?: { bookingRef: string; add: number };
  /** Free-amount lines only. */
  free?: { vat: 9 | 21; note: string };
  qty: number;
  priceCents: number;
  creditCents: number | null;
  kind: "voucher" | "merch" | "players" | "free" | "giveaway";
  /** The tab the item was added from (Tote bag is in Clothing and Shop; OS counts it there). */
  category?: AppCategoryId;
  label: string;
  detail: string;
};

type GuestButton = { ref: string; shortName: string; maskedEmail: string; room: string; start: string; when: "done" | "now" | "next"; players?: number };
type Recipient = { type: "guest"; guest: GuestButton } | { type: "email"; email: string };
type PaidVoucher = { code: string; creditCents: number; validUntil: string | null };
type PublicSale = { id: string; status: string; attempt: number; recipient: string | null; vouchers: PaidVoucher[]; lastError: string | null };

type Step = null | "guest" | "pay" | "nopay" | "fail" | "done" | "repair" | "unknown";
type GuestStage = "mode" | "room" | "pick" | "other" | "confirm";
type Terms = { itemId: number; creditCents: number; priceCents: number; label: string; step: number };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const toInput = (l: CartLine) =>
  l.players
    ? { type: "players", bookingRef: l.players.bookingRef, add: l.players.add, priceCents: l.priceCents }
    : l.free
      ? { type: "free", id: l.key.slice(5), amountCents: l.priceCents, vat: l.free.vat, note: l.free.note }
      : { type: "item", itemId: l.itemId, qty: l.qty, priceCents: l.priceCents, ...(l.category ? { category: l.category } : {}), ...(l.kind === "giveaway" ? { giveaway: true } : {}) };
const hm = (iso: string) => new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
const validUntilLabel = () => {
  const d = new Date();
  d.setMonth(d.getMonth() + VOUCHER_VALIDITY_MONTHS);
  return d.toLocaleDateString("nl-NL", { day: "numeric", month: "long", year: "numeric" });
};
const demoCode = () => "DEMO-" + Array.from({ length: 6 }, () => "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"[(Math.random() * 32) | 0]).join("");

type Config = {
  hosts: Host[];
  /** Live: L1nda could not give the hosts (never replaced by demo names). */
  hostsError?: "l1nda_missing_key" | "l1nda_auth" | "l1nda_unreachable" | null;
  defaultLocation: LocationId;
  dataMode: "demo" | "live";
  misconfigured?: boolean;
  /** Device gate: this iPad is not enrolled (401) or the gate is misconfigured (503). */
  gate?: "enrol" | "misconfigured";
  /** Why the gate refused (401): this address is not on the IP whitelist, or no whitelist and no code yet. */
  gateInfo?: { reason?: "ip_not_allowed" | "no_code"; ip?: string | null; adminRoute?: boolean };
  ordersEnabled: boolean;
  testPayment?: boolean;
  pickup?: boolean;
  scanEnabled?: boolean;
};
const CONFIG_KEY = "aftersales:config:v1";
/** This tablet's SumUp Solo, chosen once per device (two tablets, two readers; Rik, 2026-12-09). */
const READER_KEY = "aftersales:reader:v1";

/** Remove cached guest-free but internal data (host names, catalogue, reader) when the API says 401. */
function clearDeviceData() {
  try {
    for (const k of [CONFIG_KEY, READER_KEY, "aftersales:catalogue:v1"]) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
}
type ChosenReader = { id: string; name: string };
type PairedReader = { id: string; name: string; status: string; model: string | null; live?: { online: boolean; batteryLevel: number | null } | null; usedBy?: string | null };
function readStoredReader(): ChosenReader | null {
  try {
    const r = JSON.parse(localStorage.getItem(READER_KEY) ?? "null");
    return r && typeof r.id === "string" ? r : null;
  } catch {
    return null;
  }
}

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
  const [config, setConfig] = useState<Config | null>(null);
  const { catalogue, fetchedAt, error: catError, errorKind: catErrorKind, loading, refresh } = useCatalogue(config?.dataMode ?? null);
  const location = useLocation(config?.defaultLocation);

  const [host, setHost] = useState<Host | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  const [view, setView] = useState<AppCategoryId | "cart" | "pickup">("vouchers");
  const [prod, setProd] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>(null);
  const [lang, setLang] = useState<Lang>("nl");
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => applyTheme(theme), [theme]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLog, setChatLog] = useState<number[]>([]);
  const [showPrices, setShowPrices] = useState(false);
  const [confirmOut, setConfirmOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [quoteProblems, setQuoteProblems] = useState<{ quote: Quote } | null>(null);
  const [checking, setChecking] = useState(false);
  const [reader, setReader] = useState<ChosenReader | null>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [readerModal, setReaderModal] = useState<null | "show" | "required">(null);
  useEffect(() => setReader(readStoredReader()), []);
  // Device gate on: the server's binding for this iPad is the truth; the local copy only holds the name.
  // Either way the chosen reader is checked against SumUp's current list: after a Solo is paired again
  // it gets a new id, and a stale id must lead to the reader picker, not to a failed sale.
  const configKey = config ? (config.gate ?? "ok") : null;
  useEffect(() => {
    if (!config || config.gate) return;
    const pairedList = async (): Promise<PairedReader[] | null> => {
      const res = await fetch("/api/readers", { cache: "no-store" }).catch(() => null);
      if (!res?.ok) return null; // unknown (offline, SumUp down): keep the choice, the sale re-checks it
      return ((await res.json().catch(() => null)) as { readers?: PairedReader[] } | null)?.readers ?? null;
    };
    const forget = () => {
      setReader(null);
      try {
        localStorage.removeItem(READER_KEY);
      } catch {
        /* ignore */
      }
      setReaderModal("required");
    };
    fetch("/api/device", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then(async (d: { gate: boolean; device: string | null; readerId: string | null } | null) => {
        const local = readStoredReader();
        const id = d?.gate ? d.readerId : local?.id;
        if (d?.gate) setDeviceName(d.device);
        if (!id) {
          // No Solo yet on this tablet: the start screen opens with the Solo picker (Rik, 2026-12-10).
          if (d?.gate) setReader(null);
          return setReaderModal("required");
        }
        const list = await pairedList();
        if (!list) return setReader(local?.id === id ? local : { id, name: id });
        const r = list.find((x) => x.id === id);
        if (!r) return forget(); // re-paired Solo: the stored id no longer exists
        setReader({ id, name: r.name });
      })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey]);
  const [giveawayAsk, setGiveawayAsk] = useState<{ product: Product; variant: Variant } | null>(null);
  const [soldOut, setSoldOut] = useState<{ product: Product; variant: Variant } | null>(null);
  const [scanning, setScanning] = useState(false);
  const [codeEntry, setCodeEntry] = useState(false);
  const [freeOpen, setFreeOpen] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  // guest picker
  const [gs, setGs] = useState<GuestStage>("mode");
  const [gmode, setGmode] = useState<"done" | "now" | "next" | "other" | null>(null);
  const [groom, setGroom] = useState<string | null>(null);
  const [guests, setGuests] = useState<GuestButton[] | null>(null);
  useEffect(() => setAppBusy(cart.length > 0 || step === "pay"), [cart.length, step]);
  // Today's guests kept in memory only (never on the device or in the service worker), prefetched
  // when a host logs in so the picker usually opens without waiting.
  const guestMem = useRef<{ at: number; list: GuestButton[] } | null>(null);
  const [guestLoading, setGuestLoading] = useState(false);
  const fetchGuests = useCallback(async (): Promise<GuestButton[] | null> => {
    const d = (await fetch("/api/guests", { cache: "no-store" })
      .then((r) => r.json())
      .catch(() => null)) as { guests?: GuestButton[]; error?: string } | null;
    if (!d) return null;
    if (d.error === "guest_data_locked") return [];
    const list = d.guests ?? [];
    guestMem.current = { at: Date.now(), list };
    return list;
  }, []);
  const loadGuests = useCallback(async () => {
    const mem = guestMem.current;
    if (mem && Date.now() - mem.at < 60_000) {
      setGuests(mem.list);
      void fetchGuests().then((l) => l && setGuests(l)); // refresh behind the scenes
      return;
    }
    setGuestLoading(true);
    const list = await fetchGuests();
    setGuestLoading(false);
    setGuests(list ?? []);
    if (list && !list.length && guestMem.current === null) flash("Gastenlijst uit of leeg. Kies ander e-mailadres.");
  }, [fetchGuests]);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [custom, setCustom] = useState("");

  // payment
  const [attempt, setAttempt] = useState(1);
  const [paid, setPaid] = useState<{ vouchers: PaidVoucher[]; recipient: string | null; merch: boolean; players: boolean; free: boolean; nothingPaid?: boolean } | null>(null);
  const saleRef = useRef<{ id: string; clientSaleId: string } | null>(null);

  useEffect(() => {
    // Stale-while-revalidate: show the last good config (host names) at once, then replace it with a
    // fresh one from the server. Cold L1nda reads take seconds; the login screen must not wait for them.
    // Host names only (no guest data). No connection and nothing stored: an error, never demo names.
    let stored: Config | null = null;
    try {
      stored = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null");
    } catch {
      /* ignore */
    }
    if (stored && Array.isArray(stored.hosts) && stored.hosts.length) setConfig(stored);
    fetch("/api/config", { cache: "no-store" })
      .then(async (r) => {
        if (r.status === 401) {
          clearDeviceData(); // revoked or never enrolled: no host list or catalogue left on the device
          const gateInfo = (await r.clone().json().catch(() => ({}))) as Config["gateInfo"];
          return { hosts: [], defaultLocation: "beurs", dataMode: "live", ordersEnabled: false, gate: "enrol", gateInfo } as Config;
        }
        if (r.status === 503 && (await r.clone().json().catch(() => ({}))).error === "device_gate_misconfigured")
          return { hosts: [], defaultLocation: "beurs", dataMode: "live", ordersEnabled: false, gate: "misconfigured" } as Config;
        return r.json();
      })
      .then((c: Config) => {
        // L1nda unreachable but a stored list exists: keep showing it. Auth/config errors stay visible.
        if (c.hostsError === "l1nda_unreachable" && !c.gate && stored?.hosts?.length) return setConfig({ ...c, hosts: stored.hosts, hostsError: undefined });
        setConfig(c);
        if (!c.hostsError && !c.gate)
          try {
            localStorage.setItem(CONFIG_KEY, JSON.stringify(c));
          } catch {
            /* ignore */
          }
      })
      .catch(() => {
        setConfig(stored ?? { hosts: [], hostsError: "l1nda_unreachable", defaultLocation: "beurs", dataMode: "live", ordersEnabled: false });
      });
  }, []);

  const T = TEXT[lang];
  const hosts = config?.hosts ?? [];
  const cats = useMemo(() => visibleCategories(host, location), [host, location]);
  const cartCount = cart.reduce((a, l) => a + l.qty, 0);
  const cartTotal = cart.reduce((a, l) => a + l.qty * l.priceCents, 0);
  const hasVoucher = cart.some((l) => l.kind === "voucher");

  const flash = useCallback((t: string) => {
    setToast(t);
    window.setTimeout(() => setToast((cur) => (cur === t ? null : cur)), 1600);
  }, []);

  async function startTestPayment() {
    const res = await fetch("/api/test-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostId: host?.id, location, readerId: reader?.id }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (!res?.ok) return flash(data?.error === "rate_limited" ? "Even wachten: één testbetaling per minuut" : "Testbetaling lukt niet");
    flash("Testbetaling € 1 staat op de Solo");
    const id = data.payment.id as string;
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const p = await fetch(`/api/test-payment/${id}`, { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null);
      const st = p?.payment?.status;
      if (st === "refunded") return flash("Testbetaling gelukt en teruggestort");
      if (st === "refund_failed") return alert("Testbetaling gelukt, maar terugstorten mislukt. Stort € 1 handmatig terug in SumUp.");
      if (st === "failed") return flash("Testbetaling geweigerd of geannuleerd");
    }
    flash("Testbetaling: geen uitslag. Kijk in SumUp.");
  }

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
    setTheme("dark"); // login screens are always the house default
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

  // Add-to-cart flight (Rik, 2026-12-10): the white bar shows briefly, then flies into the cart block
  // and shrinks; on arrival the cart bumps and its counter updates. Transform/opacity only; taps keep
  // working (the bar has pointer-events none). prefers-reduced-motion: no flight, just bar + counter.
  const [fly, setFly] = useState<{ id: number; text: string } | null>(null);
  const flyRef = useRef<HTMLDivElement>(null);
  const cartRef = useRef<HTMLSpanElement>(null);
  const [bump, setBump] = useState(0);
  const [shown, setShown] = useState({ count: 0, total: 0 });
  useEffect(() => {
    if (!fly) setShown({ count: cartCount, total: cartTotal });
  }, [fly, cartCount, cartTotal]);
  useEffect(() => {
    if (!fly) return;
    const hold = window.setTimeout(() => {
      const bar = flyRef.current;
      const cart = cartRef.current;
      if (!bar || !cart) return setFly(null);
      const a = bar.getBoundingClientRect();
      const b = cart.getBoundingClientRect();
      const dx = b.left + b.width / 2 - (a.left + a.width / 2);
      const dy = b.top + b.height / 2 - (a.top + a.height / 2);
      bar.style.transition = "transform .5s cubic-bezier(.5,0,.75,0), opacity .5s ease-in";
      bar.style.transform = `translateX(-50%) translate(${dx}px, ${dy}px) scale(${Math.max(0.15, b.width / a.width / 2)})`;
      bar.style.opacity = "0.3";
    }, 650);
    const land = window.setTimeout(() => {
      setFly(null);
      setBump((n) => n + 1);
    }, 1170);
    return () => {
      window.clearTimeout(hold);
      window.clearTimeout(land);
    };
  }, [fly]);
  const reducedMotion = () => typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  function add(line: Omit<CartLine, "qty" | "key"> & { key?: string }) {
    const key = line.key ?? `item:${line.itemId}`;
    setCart((c) => {
      const f = c.find((l) => l.key === key);
      // Players: one line per booking; a new choice replaces the old one.
      if (f && line.kind === "players") return c.map((l) => (l === f ? { ...f, ...line, key, qty: 1 } : l));
      return f ? c.map((l) => (l === f ? { ...l, qty: l.qty + 1 } : l)) : [...c, { ...line, key, qty: 1 }];
    });
    setQuoteProblems(null);
    if (reducedMotion()) {
      flash(`${line.label} toegevoegd`);
      setBump((n) => n + 1);
    } else setFly({ id: Date.now(), text: `${line.label} toegevoegd` });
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
    // Giveaway items (promo, GIVEAWAY_ITEMS): ask "sell or give away" first.
    if (p.giveaway) return setGiveawayAsk({ product: p, variant: v });
    addMerch(p, v, false);
  }

  function addMerch(p: Product, v: Variant, giveaway: boolean) {
    const name = v.size ? `${p.name} · ${v.size}` : p.name;
    add({
      // Same Quinbook item, separate line: sold and given-away units are booked apart.
      key: giveaway ? `giveaway:${v.itemId}` : `item:${v.itemId}`,
      itemId: v.itemId,
      category: p.category,
      priceCents: giveaway ? 0 : v.priceCents,
      creditCents: null,
      kind: giveaway ? "giveaway" : "merch",
      label: giveaway ? `${name} · weggeven` : name,
      detail: giveaway ? "" : (p.subtitle ?? ""),
    });
    setProd(null);
    setGiveawayAsk(null);
  }

  // Care card code (typed or scanned): look up the exact item (size) by Quinbook iSku in the
  // cached catalogue. Found + in stock -> into the cart; sold out -> report modal. Returns false
  // when the code is unknown (or not in a category this host may sell from).
  function findByCode(sku: number): { product: Product; variant: Variant } | null {
    // Prefer the category on screen (Tote bag is in Clothing and Shop), else any this host may sell from.
    const allowed = (p: Product) => cats.some((c) => c.id === p.category);
    return catalogue
      ? (findVariantBySku(catalogue, sku, (p) => p.category === view && allowed(p)) ?? findVariantBySku(catalogue, sku, allowed))
      : null;
  }

  function sellByCode(sku: number): boolean {
    const found = findByCode(sku);
    if (!found) return false;
    sellFound(found);
    return true;
  }

  function sellFound({ product, variant }: { product: Product; variant: Variant }) {
    if (product.kind === "voucher") chooseVoucher(product);
    else if (availableStock(variant) <= 0) setSoldOut({ product, variant });
    else {
      setView(product.category);
      setProd(null);
      chooseMerch(product, variant);
    }
  }

  // QR scan (extra, behind QR_SCAN_ENABLED): same lookup as typing the code.
  const onScan = useCallback(
    (text: string) => {
      setScanning(false);
      const sku = parseScanCode(text);
      if (sku === null) return setScanError("Dit is geen Sherlocked-kaartje. Typ de code of tik het artikel aan.");
      if (!sellByCode(sku)) setScanError(`Onbekende code (${sku}). Controleer de kaart, of vernieuw de catalogus.`);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogue, cats, cart, agreed],
  );

  // Re-check price and stock on the server right before payment.
  async function checkout() {
    setChecking(true);
    try {
      const res = await fetch("/api/checkout/quote", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ hostId: host?.id, lines: cart.map(toInput) }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const quote = (await res.json()) as Quote;
      if (!quote.ok) return setQuoteProblems({ quote });
      setQuoteProblems(null);
      // Giveaway only: EUR 0.00, confirmed without the card reader.
      if (quote.noPayment) {
        saleRef.current = null;
        return setStep("nopay");
      }
      // Something to pay: this tablet must have its own reader.
      if (!reader) return setReaderModal("required");
      if (hasVoucher) {
        setGs("mode");
        setGmode(null);
        setGroom(null);
        setRecipient(null);
        setStep("guest");
        void loadGuests();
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
        const probs = quote.problems.filter((p) => p.key === l.key);
        const drop = ["not_found", "out_of_stock", "not_allowed", "booking_not_found", "players_over_max", "players_no_price", "players_unavailable", "free_invalid", "invalid_qty", "tax_unknown"];
        if (probs.some((p) => drop.includes(p.reason))) return [];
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
      lines: cart.map(toInput),
      readerId: reader?.id,
      recipient: recipient ? (recipient.type === "guest" ? { type: "guest", guestRef: recipient.guest.ref } : { type: "email", email: recipient.email }) : undefined,
    };
    try {
      const res = await fetch("/api/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStep(null);
        setView("cart");
        if (data?.error === "reader_required" || data?.error === "unknown_reader") {
          setReaderModal("required");
          return flash("Pinapparaat niet gekoppeld of niet bereikbaar. Kies het pinapparaat opnieuw.");
        }
        if (res.status === 401) return window.location.reload(); // iPad no longer enrolled: back to the code screen
        if (data?.error === "durable_log_required") return flash("Afrekenen staat uit. Meld het de manager.");
        flash("Afrekenen lukt niet. Probeer opnieuw.");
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
    let missing = 0;
    const tick = async () => {
      if (saleRef.current?.id !== id) return;
      try {
        const res = await fetch(`/api/sales/${id}`, { cache: "no-store" });
        if (res.status === 404) {
          // The server no longer knows this sale: never keep the host waiting on a payment we cannot see.
          if (++missing >= 2) return setStep("unknown");
        } else missing = 0;
        const { sale } = (await res.json()) as { sale?: PublicSale };
        if (!sale) throw new Error("no sale");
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
    setPaid({ vouchers, recipient: to, merch: cart.some((l) => l.kind === "merch" || l.kind === "giveaway"), players: cart.some((l) => l.kind === "players"), free: cart.some((l) => l.kind === "free"), nothingPaid: cartTotal === 0 });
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
  // Live was asked for but Quinbook credentials are missing: never sell from demo data.
  if (config?.misconfigured)
    return (
      <div className="center">
        <div>
          <h1 className="bad">Quinbook niet gekoppeld</h1>
          <p>Live staat aan, maar de Quinbook-sleutels ontbreken op de server. Verkopen kan nu niet.</p>
        </div>
      </div>
    );
  // Not enrolled (first start, or the iPad's code was changed or removed): the code screen.
  if (config?.gate === "enrol" || catErrorKind === "device") return <EnrolScreen info={config?.gateInfo} />;
  if (config?.gate === "misconfigured")
    return (
      <div className="center">
        <div>
          <h1 className="bad">Not set up | Niet ingesteld</h1>
          <p>Device codes are missing on the server. | De koppelcodes ontbreken op de server.</p>
        </div>
      </div>
    );
  // Live: no host list from L1nda. Show why; never fall back to demo names.
  if (config?.hostsError && !host)
    return (
      <div className="center">
        <div>
          <h1 className="bad">{config.hostsError === "l1nda_auth" ? "L1nda login geweigerd" : config.hostsError === "l1nda_missing_key" ? "L1nda niet gekoppeld" : "L1nda niet bereikbaar"}</h1>
          <p>
            {config.hostsError === "l1nda_auth"
              ? "De L1nda-sleutel klopt niet. De hostlijst kan niet geladen worden."
              : config.hostsError === "l1nda_missing_key"
                ? "De L1nda-sleutel ontbreekt op de server. De hostlijst kan niet geladen worden."
                : "De hostlijst kan niet geladen worden."}
          </p>
          <p className="actions">
            <button className="go" onClick={() => window.location.reload()}>
              Opnieuw
            </button>
          </p>
        </div>
      </div>
    );
  // No usable catalogue and the fetch failed: a clear full-screen error instead of (stale) products.
  if (!catalogue && catErrorKind && !loading)
    return (
      <div className="center">
        <div>
          <h1 className="bad">
            {catErrorKind === "auth" ? "Quinbook login geweigerd" : catErrorKind === "misconfigured" ? "Quinbook niet gekoppeld" : "Quinbook niet bereikbaar"}
          </h1>
          <p>
            {catErrorKind === "auth"
              ? "De Quinbook-sleutel klopt niet. Verkopen kan nu niet."
              : catErrorKind === "misconfigured"
                ? "De Quinbook-sleutels ontbreken op de server. Verkopen kan nu niet."
                : "De catalogus kon niet geladen worden. Verkopen kan nu niet."}
          </p>
          <p className="actions">
            <button className="go" onClick={refresh}>
              Opnieuw
            </button>
          </p>
        </div>
      </div>
    );
  // The Solo picker, also on the start screen: a tablet without a Solo chooses one before anyone logs in.
  const readerModalEl = readerModal && (
    <ReaderModal
      current={reader}
      required={readerModal === "required"}
      onClose={() => setReaderModal(null)}
      onChoose={(r) => {
        try {
          localStorage.setItem(READER_KEY, JSON.stringify(r));
        } catch {
          /* stays in memory for this session */
        }
        setReader(r);
        setReaderModal(null);
        if (host) flash(`Card reader | Pinapparaat: ${r.name}`);
      }}
    />
  );
  if (!host) {
    return (
      <>
        <Login
          hosts={hosts}
          letter={letter}
          setLetter={setLetter}
          onHost={(h) => {
            setHost(h);
            const prefs = loadHostPrefs(h.id); // language and light/dark, remembered per host
            setLang(prefs.lang);
            setTheme(prefs.theme);
            void refresh(); // fresh prices, stock and items for every shift
            void fetchGuests(); // warm the server cache and keep today's guests in memory
          }}
          catalogueInfo={{ fetchedAt, loading, error: catError, source: catalogue?.source ?? null, refresh }}
          location={location}
          dataMode={config?.dataMode ?? null}
          />
        {readerModalEl}
        <LiveLoader active={!config} label="Hosts ophalen | Fetching hosts" onRetry={() => window.location.reload()} />
      </>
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
  else if (step === "pay")
    body = (
      <PayStep
        total={cartTotal}
        attempt={attempt}
        simulate={!config?.ordersEnabled}
        onPaid={simulatePaid}
        onDeclined={simulateDeclined}
        onCancel={cancelPayment}
        // EUR 1.00 test on this tablet's Solo, refunded automatically (server: /api/test-payment). In
        // simulation the button only confirms that nothing goes to the Solo.
        onTestPayment={config?.testPayment ? startTestPayment : config?.ordersEnabled ? undefined : () => flash("Simulatie: er gaat geen € 1 naar de Solo")}
      />
    );
  else if (step === "fail") body = <FailStep onRetry={startPayment} onBack={cancelPayment} />;
  else if (step === "repair") body = <RepairStep onDone={reset} />;
  else if (step === "unknown") body = <UnknownStep onDone={reset} />;
  else if (step === "nopay")
    body = (
      <NoPaymentStep
        onConfirm={() => (config?.ordersEnabled ? startLiveSale() : simulatePaid())}
        onBack={() => {
          setStep(null);
          setView("cart");
        }}
      />
    );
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
  else if (view === "pickup") body = <PickupView hostId={host?.id ?? ""} flash={flash} />;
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
        onFree={() => setFreeOpen(true)}
        checking={checking}
        goVouchers={() => setView("vouchers")}
      />
    );
  else if (view === "vouchers") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={chooseVoucher} category="vouchers" />;
  else if (view === "test") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={(p) => (p.kind === "voucher" ? chooseVoucher(p) : chooseMerch(p))} category="test" />;
  else if (view === "players")
    body = <PlayersView hostId={host.id} location={location} onAdd={(line) => add(line)} onDone={flash} />;
  else
    body = (
      <ProductsView
        catalogue={catalogue}
        category={view}
        prod={prod}
        setProd={setProd}
        onChoose={(p, v) => (p.kind === "voucher" ? chooseVoucher(p) : chooseMerch(p, v))}
        onSoldOut={(p, v) => setSoldOut({ product: p, variant: v })}
        onCodeEntry={() => setCodeEntry(true)}
        onScan={
          config?.scanEnabled
            ? () => {
                setScanError(null);
                setScanning(true);
              }
            : undefined
        }
      />
    );

  const freeLine = cart.find((l) => l.kind === "free") ?? null;
  const showChat = !step && (terms || view === "vouchers");

  return (
    <>
      <LiveLoader active={guestLoading} label="Gasten ophalen | Fetching guests" onRetry={() => void loadGuests()} onClose={() => setGuestLoading(false)} />
      <LiveLoader active={!catalogue && loading} label="Producten ophalen | Fetching products" onRetry={() => void refresh()} />
      <div className="app">
        <nav className="rail">
          {(catalogue?.source === "demo" || config?.dataMode === "demo") && <div className="demotag">DEMO</div>}
          {/* One menu behind the host name (Rik, 2026-12-10): Solo, Help, Refresh, Log out, version. */}
          <div className="who">
            <button className="whobtn" onClick={() => setMenuOpen(true)} aria-haspopup="dialog">
              <b>{host.name}</b>
              <span className={`whosub ${reader ? "" : "none"}`}>{reader ? `Solo: ${reader.name}` : "Geen Solo | No Solo"} · Menu ▾</span>
            </button>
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
          {config?.pickup && (
            <button
              className={`nav ${view === "pickup" && !step && !terms ? "on" : ""}`}
              onClick={() => {
                setView("pickup");
                setProd(null);
                setStep(null);
                setTerms(null);
                setChatOpen(false);
              }}
            >
              <PickupIcon />
              Pickup
            </button>
          )}
          {/* "Payment" header + cart summary are one block that opens the cart / checkout (Rik, 2026-12-09). */}
          <button
            className={`paybox ${cartCount ? "has" : ""} ${view === "cart" && !step ? "on" : ""}`}
            onClick={() => {
              setView("cart");
              setProd(null);
              setStep(null);
              setTerms(null);
            }}
          >
            <span className="payh">
              <EuroIcon />
              Payment
            </span>
            <span className="cartbtn" ref={cartRef} key={bump} data-bump={bump > 0 ? "1" : undefined}>
              <small>
                <CartIcon /> Winkelwagen
              </small>
              <b>{shown.count ? `${shown.count} × · ${eur(shown.total)}` : "Leeg"}</b>
            </span>
          </button>
        </nav>
        <main className="main">{body}</main>
      </div>
      {(showChat || chatOpen) && <Chat T={T} open={chatOpen} setOpen={setChatOpen} log={chatLog} setLog={setChatLog} />}
      {menuOpen && (
        <AppMenu
          readerName={reader?.name ?? null}
          deviceName={deviceName ? shortDeviceName(deviceName) : null}
          busy={step === "pay" ? "payment" : cart.length ? "cart" : "idle"}
          onClose={() => setMenuOpen(false)}
          lang={lang}
          onLang={(l) => {
            setLang(l);
            if (host) saveHostPrefs(host.id, { lang: l });
          }}
          theme={theme}
          onTheme={(t) => {
            setTheme(t);
            if (host) saveHostPrefs(host.id, { theme: t });
          }}
          onSolo={() => {
            setMenuOpen(false);
            setReaderModal("show");
          }}
          onHelp={() => {
            setMenuOpen(false);
            setChatOpen(true);
          }}
          onLogout={() => {
            setMenuOpen(false);
            if (step === "pay") return window.alert("Niet tijdens het betalen | Not during a payment");
            if (cart.length) setConfirmOut(true);
            else reset();
          }}
        />
      )}
      {showPrices && catalogue && <PricesModal catalogue={catalogue} T={T} onClose={() => setShowPrices(false)} />}
      {readerModalEl}
      {giveawayAsk && (
        <div className="modal" role="dialog" aria-label={giveawayAsk.product.name}>
          <div className="panel codepanel">
            <Swatch p={giveawayAsk.product} src={giveawayAsk.variant.imageUrl ?? giveawayAsk.product.imageUrl} className="pimg big" />
            <h2 style={{ marginTop: 14 }}>
              <Title name={giveawayAsk.product.name} />
            </h2>
            <div className="choice2">
              <button className="go" onClick={() => addMerch(giveawayAsk.product, giveawayAsk.variant, false)}>
                Verkopen {eur(giveawayAsk.variant.priceCents)}
              </button>
              <button className="ghost" onClick={() => addMerch(giveawayAsk.product, giveawayAsk.variant, true)}>
                Weggeven (gratis)
              </button>
            </div>
            <button className="linkbtn" onClick={() => setGiveawayAsk(null)}>
              Annuleren
            </button>
          </div>
        </div>
      )}
      {freeOpen && (
        <FreeAmountModal
          // One free line per cart (until Quinbook proves two stay apart): a second tap edits it.
          initial={freeLine?.free ? { amountCents: freeLine.priceCents, vat: freeLine.free.vat, note: freeLine.free.note } : undefined}
          onClose={() => setFreeOpen(false)}
          onAdd={(amountCents, vat, note) => {
            setFreeOpen(false);
            const line: CartLine = {
              key: freeLine?.key ?? `free:${crypto.randomUUID()}`,
              qty: 1,
              itemId: 0,
              free: { vat, note },
              priceCents: amountCents,
              creditCents: null,
              kind: "free",
              label: `Vrij bedrag · ${vat}% btw`,
              detail: note,
            };
            if (freeLine) {
              setCart(cart.map((l) => (l.key === freeLine.key ? line : l)));
              setQuoteProblems(null);
            } else add(line);
          }}
        />
      )}
      {codeEntry && (
        <CodeEntryModal onClose={() => setCodeEntry(false)} lookup={findByCode} refresh={refresh} onSell={(f) => {
            setCodeEntry(false);
            sellFound(f);
          }}
        />
      )}
      {scanning && <Scanner onCode={onScan} onClose={() => setScanning(false)} />}
      {scanError && (
        <div className="modal">
          <div className="panel">
            <h2>Niet gevonden</h2>
            <p>{scanError}</p>
            <div className="row">
              <button className="ghost" onClick={() => setScanError(null)}>
                Sluiten
              </button>
              <button
                className="go"
                onClick={() => {
                  setScanError(null);
                  setScanning(true);
                }}
              >
                Opnieuw scannen
              </button>
            </div>
          </div>
        </div>
      )}
      {soldOut && (
        <SoldOutModal
          name={soldOut.product.name}
          variant={soldOut.product.sized ? soldOut.variant.size : null}
          onCancel={() => setSoldOut(null)}
          onReport={() => {
            const { product, variant } = soldOut;
            const v = product.sized ? variant.size : null;
            setSoldOut(null);
            flash(`Gemeld: ${product.name}${v ? ` ${v}` : ""} is op`);
            fetch("/api/stock-reports", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ hostId: host.id, location, itemId: variant.itemId, name: product.name, variant: v }),
            }).catch(() => {
              /* best effort */
            });
          }}
        />
      )}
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
      {fly && (
        <div key={fly.id} ref={flyRef} className="toast show flybar" role="status">
          {fly.text}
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
  // One refresh control only: the footer's hard refresh (AppFooter) replaces the catalogue refresh here.
  const footer = (
    <AppFooter
      busy="idle"
      // One date/time only in the footer: the deploy time (Rik, 2026-12-10); no catalogue time.
      info={`${LOCATIONS[props.location].name} · ${(ci.source ?? props.dataMode) === "demo" ? "DEMO" : (ci.source ?? props.dataMode) === "live" ? "Quinbook" : "…"}${ci.error ? " · Error | Fout" : ""}`}
      onLogin={() => props.setLetter(null)}
    />
  );
  if (!letter) {
    return (
      <div className="login">
        <h1>Who is selling? | Wie verkoopt?</h1>
        {hosts.some((h) => h.today) && (
          <div className="names today">
            {hosts
              .filter((h) => h.today)
              .map((h) => (
                <button key={h.id} onClick={() => onHost(h)}>
                  {h.name}
                </button>
              ))}
          </div>
        )}
        <p className="note">First letter of your last name | Eerste letter van je achternaam</p>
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
          Back | Terug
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
  const [info, setInfo] = useState(false);
  return (
    <>
      {info && (
        <div className="modal" role="dialog" aria-label={T.vouchers} onClick={() => setInfo(false)}>
          <div className="panel" style={{ maxWidth: 520, textAlign: "left" }}>
            <h2>{T.vouchers}</h2>
            <ul className="info">
              {T.voucherInfo.map((x) => (
                <li key={x}>{x}</li>
              ))}
            </ul>
            <button className="ghost" style={{ width: "100%" }} onClick={() => setInfo(false)}>
              {T.close}
            </button>
          </div>
        </div>
      )}
      <div className="top">
        <div>
          <h1>
            {test ? "Test" : T.vouchers}
            {!test && (
              <button className="ibtn" aria-label="Info" onClick={() => setInfo(true)}>
                i
              </button>
            )}
          </h1>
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

/** Product title: the first " - " in a Quinbook name becomes a line break (Rik, 2026-12-09). */
function Title({ name }: { name: string }) {
  const [a, b] = titleLines(name);
  return b ? (
    <>
      {a}
      <br />
      {b}
    </>
  ) : (
    <>{a}</>
  );
}

function Swatch({ p, src, className }: { p: Product; src?: string | null; className?: string }) {
  const url = src ?? p.imageUrl;
  const [broken, setBroken] = useState(false);
  if (url && !broken) {
    // Plain <img>: product photos come straight from cdn.quinbook.com and are cached by the service worker.
    // No referrer, in case the CDN refuses hotlinks; a failed load falls back to the plain tile.
    // eslint-disable-next-line @next/next/no-img-element
    return <img className={className ?? "pimg"} src={url} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  }
  return (
    <div className={`sw ${className ?? ""}`}>
      {/* No product photo: the Sherlocked mark (the full logo is unreadable this small). */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/logo-mark.png" alt="" />
    </div>
  );
}

const allSizes = (p: Product) => p.variants.every((v) => isSize(v.size));

function ProductsView(props: {
  catalogue: Catalogue;
  category: AppCategoryId;
  prod: string | null;
  setProd: (id: string | null) => void;
  onChoose: (p: Product, v?: Variant) => void;
  onSoldOut: (p: Product, v: Variant) => void;
  onCodeEntry: () => void;
  onScan?: () => void;
}) {
  const { catalogue, category, prod } = props;
  const catName = { vouchers: "Vouchers", players: "Players", clothing: "Clothing", shop: "Shop", specials: "Specials", test: "Test" }[category];
  const product = prod ? catalogue.products.find((p) => p.id === prod) : null;
  if (product) {
    return (
      <>
        <div className="top">
          <div>
            <button className="back" onClick={() => props.setProd(null)}>
              ‹ Terug naar {catName}
            </button>
            <h1 style={{ marginTop: 16 }}>
              <Title name={product.name} />
            </h1>
            <p className="note">{eur(Math.min(...product.variants.map((v) => v.priceCents)))}</p>
          </div>
          <Swatch p={product} className="pimg big" />
        </div>
        <div className="sizes">
          {product.variants.map((v) => {
            const n = availableStock(v);
            return (
              <button key={v.itemId} className={`size ${n <= 0 ? "off" : ""}`} onClick={() => (n <= 0 ? props.onSoldOut(product, v) : props.onChoose(product, v))}>
                {v.size}
                {(n <= 0 || Number.isFinite(n)) && <small>{n <= 0 ? "op" : n === 1 ? "1 stuk" : `${n} stuks`}</small>}
                <small className="isku">Code {v.sku}</small>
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
        </div>
        {category === "clothing" && (
          <div className="topbtns">
            {props.onScan && (
              <button className="ghost" style={{ minHeight: 52 }} onClick={props.onScan}>
                <ScanIcon /> Scan
              </button>
            )}
            <button className="ghost codebtn" onClick={props.onCodeEntry}>
              Code invoeren
            </button>
          </div>
        )}
      </div>
      {!items.length && <Empty category={category} warnings={catalogue.warnings} />}
      <div className="grid">
        {items.map((p) => {
          const inStock = productInStock(p);
          const total = p.variants.reduce((a, v) => a + availableStock(v), 0);
          const min = Math.min(...p.variants.map((v) => v.priceCents));
          const have = p.variants.filter((v) => availableStock(v) > 0).length;
          const stockLabel = !inStock
            ? "· op"
            : p.sized
              ? `· ${have} van ${p.variants.length} ${allSizes(p) ? "maten" : "kleuren"}`
              : Number.isFinite(total)
                ? `· ${total} op voorraad`
                : "";
          return (
            <button
              key={p.id}
              className={`tile ${inStock ? "" : "off"}`}
              // A sold-out single item stays tappable: it opens the "report sold out" question.
              onClick={() => (!inStock && !p.sized ? props.onSoldOut(p, p.variants[0]) : props.onChoose(p))}
            >
              <Swatch p={p} />
              <span>
                <b>
                  <Title name={p.name} />
                </b>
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
              {!p.sized && <span className="isku">Code {p.variants[0].sku}</span>}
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
    case "tax_unknown":
      return "btw onbekend, nu niet te verkopen. Meld het de manager";
    case "booking_not_found":
      return "boeking niet meer gevonden";
    case "players_over_max":
      return `meer dan het maximum${p.max ? ` (${p.max})` : ""} spelers`;
    case "players_no_payment":
      return "geen bijbetaling: bevestig de wijziging in Players, niet via de winkelwagen";
    case "players_below_card_minimum":
      return `${eur(p.priceCents)} is te laag voor de pin: gebruik Vrij bedrag in de winkelwagen of reken bij de balie af`;
    case "players_unavailable":
      return p.message ? `prijs niet beschikbaar (${p.message})` : "prijs niet beschikbaar";
    case "free_invalid":
      return p.field === "count" ? "maximaal één vrij bedrag per verkoop" : p.field === "note" ? "notitie ontbreekt" : p.field === "vat" ? "ongeldig btw-tarief" : "ongeldig bedrag";
    case "players_no_price":
      return "geen prijs voor dit aantal spelers in Quinbook";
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
  onFree: () => void;
}) {
  const { cart, setCart, problems } = props;
  if (!cart.length)
    return (
      <>
        <div className="top">
          <h1>Winkelwagen</h1>
          <button className="ghost" onClick={props.onFree}>
            Vrij bedrag
          </button>
        </div>
        <div className="panel">
          <p>Nog niets gekozen.</p>
          <button className="ghost" onClick={props.goVouchers}>
            Naar vouchers
          </button>
        </div>
      </>
    );
  const label = (key: string) => cart.find((l) => l.key === key)?.label ?? key;
  return (
    <>
      <div className="top">
        <h1>Winkelwagen</h1>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="ghost" onClick={props.onFree}>
            Vrij bedrag
          </button>
          <button className="rm" onClick={() => setCart([])}>
            Alles leegmaken
          </button>
        </div>
      </div>
      {problems && (
        <div className="panel warn" role="alert" style={{ marginBottom: 16 }}>
          <b>Even checken: Quinbook zegt iets anders</b>
          <ul>
            {problems.problems.map((p, i) => (
              <li key={i}>
                {label(p.key)}: {problemText(p)}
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
          <div className="line" key={l.key}>
            <div>
              <b>{l.label}</b>
              <br />
              <span className="note">{l.detail}</span>
            </div>
            {l.kind === "players" || l.kind === "free" ? (
              <span />
            ) : (
            <div className="qty">
              <button className="qb" aria-label="Minder" onClick={() => setCart(l.qty <= 1 ? cart.filter((_, j) => j !== i) : cart.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)))}>
                −
              </button>
              <b>{l.qty}</b>
              <button className="qb" aria-label="Meer" onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>
                +
              </button>
            </div>
            )}
            <b className="lp">{l.kind === "giveaway" ? "Gratis" : eur(l.qty * l.priceCents)}</b>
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
  mode: "done" | "now" | "next" | "other" | null;
  setMode: (m: "done" | "now" | "next" | "other" | null) => void;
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
  const MODES = { done: ["Net klaar", "Speler die net uit een kamer komt"], now: ["Speelt nu", "Groep die nu in een kamer zit"], next: ["Begint straks", "Speler die zo gaat spelen"], other: ["Ander e-mailadres", "Nieuw adres invoeren"] } as const;
  const crumbs = [stage !== "mode" && mode ? MODES[mode][0] : "", room && (stage === "pick" || (stage === "confirm" && recipient?.type === "guest")) ? room : ""].filter(Boolean).join(" › ");

  const pickMode = (m: "done" | "now" | "next" | "other") => {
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
      <div className="choices four">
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
            const x = bookingsFor(guests, r, mode)[0];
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
                <span className="sub">{x ? `${mode === "next" ? "Begint" : "Gestart"} ${hm(x.start)}` : "Geen boeking"}</span>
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
    const list = bookingsFor(guests, room, mode);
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
              {g.players ? ` · ${g.players} sp.` : ""}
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
          <span />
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
          <div key={l.key} className="line two-col">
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

function PayStep(props: {
  total: number;
  attempt: number;
  simulate: boolean;
  onPaid: () => void;
  onDeclined: () => void;
  onCancel: () => void;
  /** EUR 1.00 test on the Solo. Only offered where the server allows it (simulation: simulated). */
  onTestPayment?: () => void;
}) {
  const retry = props.attempt > 1;
  return (
    <div className="center">
      <div className="paystep">
        <div className="paysolo" aria-hidden="true">
          <span className="ring" />
          <span className="ring r2" />
          <span className="ring r3" />
          <SoloArt online={true} />
        </div>
        <div className="paytext">
          <div className="payamount">{eur(props.total)}</div>
          {retry && (
            <div className="retry">
              Geweigerd. Poging {props.attempt} van {MAX_PAYMENT_ATTEMPTS}
            </div>
          )}
          <h1>{retry ? "Probeer het nog een keer" : "Laat de gast pinnen"}</h1>
          {retry && <p className="note">Pas in de chipsleuf en pincode, of een andere pas.</p>}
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
            {props.onTestPayment && (
              <button className="ghost" onClick={props.onTestPayment}>
                Testbetaling € 1
              </button>
            )}
            <button className="ghost" onClick={props.onCancel}>
              Annuleer
            </button>
          </p>
          {props.simulate && <p className="note">Simulatie: betalen staat uit.</p>}
        </div>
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

function UnknownStep({ onDone }: { onDone: () => void }) {
  return (
    <div className="center">
      <div>
        <h1 className="bad">Status onbekend</h1>
        <p className="note">Kijk in SumUp of er betaald is. Niet opnieuw laten betalen. Meld het de manager.</p>
        <p className="actions">
          <button className="go" onClick={onDone}>
            Begrepen, uitloggen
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

/** A drawn SumUp Solo: light touch screen with the contactless sign, in its bumper. Dimmed when offline. */
function SoloArt({ online }: { online: boolean | null }) {
  return (
    <svg className={`soloart ${online === false ? "off" : ""}`} viewBox="0 0 120 128" aria-hidden="true">
      <rect x="4" y="6" width="112" height="116" rx="18" className="bumper" />
      <rect x="14" y="16" width="92" height="96" rx="6" className="screen" />
      <g className="ink" fill="none" strokeWidth="3" strokeLinecap="round">
        <ellipse cx="60" cy="68" rx="27" ry="17" strokeWidth="1.5" />
        <path d="M44 62a9 9 0 0 1 0 12" />
        <path d="M50 58a15 15 0 0 1 0 20" />
        <path d="M56 54a21 21 0 0 1 0 28" />
        <rect x="63" y="60" width="13" height="9" rx="2" transform="rotate(20 69 64)" />
        <path d="M70 72l14 6M76 62l12 16" />
      </g>
      <g className="dots">
        <circle cx="33" cy="102" r="2.4" />
        <circle cx="51" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
        <circle cx="69" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
        <circle cx="87" cy="102" r="2.4" fill="none" strokeWidth="1.2" />
      </g>
    </svg>
  );
}

// This tablet's reader: chosen once from the paired Solos, changed only on purpose.
// Always bilingual (English | Dutch): the picker is also seen before anyone has chosen a language.
function ReaderModal({
  current,
  required,
  onClose,
  onChoose,
}: {
  current: ChosenReader | null;
  required: boolean;
  onClose: () => void;
  onChoose: (r: ChosenReader) => void;
}) {
  const [picking, setPicking] = useState(!current);
  const [readers, setReaders] = useState<PairedReader[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ reader: PairedReader; usedBy: string } | null>(null);
  useEffect(() => {
    if (!picking) return;
    fetch("/api/readers", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setReaders(((await r.json()) as { readers: PairedReader[] }).readers);
      })
      .catch(() => setError("The card readers could not be loaded. | Pinapparaten konden niet geladen worden."));
  }, [picking]);

  // Bind on the server (device gate); 409 when the other iPad uses this Solo, unless confirmed.
  async function choose(r: PairedReader, force = false) {
    setError(null);
    const res = await fetch("/api/device/reader", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ readerId: r.id, force }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (res?.status === 409 && data.error === "reader_in_use") return setConfirm({ reader: r, usedBy: data.usedBy });
    if (res?.status === 409 && data.error === "reader_fixed") return setError("This iPad is fixed to another card reader. | Deze iPad is vast gekoppeld aan een ander pinapparaat.");
    if (!res?.ok) return setError("Could not choose. Try again. | Kiezen lukt niet. Probeer opnieuw.");
    onChoose({ id: r.id, name: r.name });
  }

  if (confirm)
    return (
      <div className="modal" role="dialog" aria-label="Card reader | Pinapparaat">
        <div className="panel codepanel readerpanel">
          <h2>{confirm.reader.name}</h2>
          <p>{confirm.usedBy} chose this card reader earlier. If you choose it too, both iPads can send to it.</p>
          <p>{confirm.usedBy} heeft dit pinapparaat eerder gekozen. Kies je het toch, dan kunnen beide iPads ernaar sturen.</p>
          <div className="row">
            <button className="ghost" onClick={() => setConfirm(null)}>
              Back | Terug
            </button>
            <button className="go" onClick={() => choose(confirm.reader, true)}>
              Choose anyway | Toch kiezen
            </button>
          </div>
        </div>
      </div>
    );
  return (
    <div className="modal" role="dialog" aria-label="Card reader | Pinapparaat">
      <div className="panel codepanel readerpanel">
        <h2>{required ? "Choose your card reader | Kies je pinapparaat" : "Card reader | Pinapparaat"}</h2>
        {!picking && current ? (
          <>
            <div className="readercards one">
              <div className="readerpick on">
                <SoloArt online={null} />
                <b>{current.name}</b>
              </div>
            </div>
            <div className="row">
              <button className="ghost" onClick={onClose}>
                Close | Sluiten
              </button>
              <button className="ghost" onClick={() => setPicking(true)}>
                Change | Wijzigen
              </button>
            </div>
          </>
        ) : (
          <>
            {required && <p>Pick the SumUp Solo at this desk. | Kies de SumUp Solo bij deze balie.</p>}
            {error && <p className="bad">{error}</p>}
            {!error && readers === null && <p>Loading… | Laden…</p>}
            {readers && !readers.length && <p className="bad">No paired card reader found. | Geen gekoppeld pinapparaat gevonden.</p>}
            <div className={`readercards ${readers?.length === 1 ? "one" : ""}`}>
              {readers?.map((r) => {
                const online = r.live ? r.live.online : null;
                const battery = r.live?.batteryLevel ?? null;
                return (
                  <button key={r.id} className={`readerpick ${current?.id === r.id ? "on" : ""}`} onClick={() => choose(r)}>
                    <SoloArt online={online} />
                    <b>{r.name}</b>
                    <small>
                      {online !== null && <span className={`dot ${online ? "ok" : "off"}`} />}
                      {online === null ? "" : online ? "Online" : "Offline"}
                      {battery != null ? ` · ${battery}%` : ""}
                    </small>
                    {battery != null && battery <= 20 && <small className="warnline">Charge it | Opladen</small>}
                    {r.usedBy && (
                      <small>
                        In use by | In gebruik door {r.usedBy}
                      </small>
                    )}
                  </button>
                );
              })}
            </div>
            <button className="linkbtn" onClick={onClose}>
              Cancel | Annuleren
            </button>
          </>
        )}
      </div>
    </div>
  );
}

// First start on a new iPad (device gate): one field for this iPad's code. Short, bilingual.
function EnrolScreen({ info }: { info?: Config["gateInfo"] }) {
  // With an IP whitelist (as the host cockpit): tell the visitor their address; the code is the admin route.
  const blockedByIp = info?.reason === "ip_not_allowed";
  const [code, setCode] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    setMsg(null);
    const res = await fetch("/api/enrol", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: code.trim() }) }).catch(() => null);
    setBusy(false);
    if (res?.ok) return window.location.reload();
    setMsg(res?.status === 429 ? "Wait a moment | Even wachten" : res?.status === 401 ? "Wrong code | Onjuiste code" : "No connection | Geen verbinding");
  }
  return (
    <div className="login">
      <h1>{blockedByIp ? "No access from here | Geen toegang vanaf hier" : "Connect this iPad | Koppel deze iPad"}</h1>
      {blockedByIp && (
        <>
          <p className="note">
            This address is not on the list. | Dit adres staat niet op de lijst. IP: <b>{info?.ip ?? "?"}</b>
          </p>
          <p className="note">The shop only opens on the Sherlocked network. An admin can add this address in Sherlocked OS (After Sales, Settings).</p>
          <p className="note">De shop werkt alleen op het netwerk van Sherlocked. Een admin kan dit adres toevoegen in Sherlocked OS (After Sales, Settings).</p>
          {info?.adminRoute !== false && <p className="note">Admin? Enter your code. | Admin? Vul je code in.</p>}
        </>
      )}
      {info?.adminRoute !== false && (
      <form
        className="enrol"
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) void submit();
        }}
      >
        <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="Code" autoComplete="off" autoCapitalize="characters" spellCheck={false} aria-label="Code" />
        <button className="go" disabled={!code.trim() || busy}>
          Connect | Koppelen
        </button>
      </form>
      )}
      {msg && <p className="bad">{msg}</p>}
    </div>
  );
}

// Giveaway only (EUR 0.00): nothing on the card reader; the host confirms.
function NoPaymentStep({ onConfirm, onBack }: { onConfirm: () => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <div className="center">
      <div>
        <h1>Niets te betalen</h1>
        <div className="amt" style={{ margin: "18px 0" }}>
          {eur(0)}
        </div>
        <p className="actions">
          <button className="ghost" onClick={onBack} disabled={busy}>
            Terug
          </button>
          <button
            className="go"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onConfirm();
            }}
          >
            Bevestigen
          </button>
        </p>
      </div>
    </div>
  );
}

function DoneStep({ paid, host, onDone }: { paid: { vouchers: PaidVoucher[]; recipient: string | null; merch: boolean; players: boolean; free: boolean; nothingPaid?: boolean } | null; host: Host; onDone: () => void }) {
  const vouchers = paid?.vouchers ?? [];
  return (
    <div className="center">
      <div>
        <div className="okmark">
          <CheckIcon size={52} />
        </div>
        <h1>{paid?.nothingPaid ? "Klaar" : "Betaald"}</h1>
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
          </>
        ) : null}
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

function SoldOutModal({ name, variant, onCancel, onReport }: { name: string; variant: string | null; onCancel: () => void; onReport: () => void }) {
  return (
    <div className="modal">
      <div className="panel">
        <h2>
          {name}
          {variant ? ` · ${variant}` : ""} is op
        </h2>
        <p>Melden dat dit op is?</p>
        <div className="row">
          <button className="ghost" onClick={onCancel}>
            Annuleren
          </button>
          <button className="go" onClick={onReport}>
            Ja, melden
          </button>
        </div>
      </div>
    </div>
  );
}

type PlayersStage = "mode" | "room" | "pick" | "other" | "add";

// Players: add players to an existing booking. The price difference comes from the room price
// table (Quinbook room voucher items). Bookings come from a MOCKED route for now (/api/bookings);
// updating the booking in Quinbook is being researched by the quinbook stream.
function PlayersView({
  hostId,
  location,
  onAdd,
  onDone,
}: {
  hostId: string;
  location: LocationId;
  onAdd: (line: Omit<CartLine, "qty">) => void;
  onDone: (message: string) => void;
}) {
  const [committing, setCommitting] = useState(false);
  const [commitError, setCommitError] = useState<string | null>(null);
  const [stage, setStage] = useState<PlayersStage>("mode");
  const [mode, setMode] = useState<"done" | "now" | "next" | "other" | null>(null);
  const [room, setRoom] = useState<string | null>(null);
  const [list, setList] = useState<BookingInfo[] | null>(null);
  const [booking, setBooking] = useState<BookingInfo | null>(null);
  const [k, setK] = useState(1);
  const [email, setEmail] = useState("");
  const [miss, setMiss] = useState(false);
  const [searching, setSearching] = useState(false);
  // Price comes from the server (live: Quinbook cart calculate; demo: room price table).
  const [pq, setPq] = useState<{ key: string; q: PlayersQuote } | null>(null);
  const quoteKey = booking ? `${booking.ref}:${k}` : null;
  useEffect(() => {
    if (!booking || !quoteKey) return;
    let live = true;
    fetch("/api/players/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ bookingRef: booking.ref, add: k }) })
      .then((r) => r.json())
      .then((q: PlayersQuote) => live && setPq({ key: quoteKey, q }))
      .catch(() => live && setPq({ key: quoteKey, q: { ok: false, reason: "unavailable", max: null, message: "geen verbinding" } }));
    return () => {
      live = false;
    };
  }, [booking, k, quoteKey]);

  const [bookingsKey, setBookingsKey] = useState(0);
  useEffect(() => {
    setList(null);
    fetch("/api/bookings", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setList(d.bookings ?? []))
      .catch(() => setList([]));
  }, [bookingsKey]);

  const MODES = { done: ["Al gespeeld", "Heeft al eerder vandaag gespeeld"], now: ["Speelt nu", "Groep die nu in een kamer zit"], next: ["Moet nog beginnen", "Groep die zo gaat spelen"], other: ["Ander e-mailadres", "Zoek de boeking op e-mail"] } as const;
  const choose = (b: BookingInfo) => {
    setBooking(b);
    setK(1);
    setStage("add");
  };
  const back = () => {
    const prev: Record<PlayersStage, PlayersStage> = { mode: "mode", room: "mode", other: "mode", pick: "room", add: mode === "other" ? "other" : "pick" };
    const b = prev[stage];
    if (b === "mode") setMode(null);
    setStage(b);
  };
  async function find() {
    setSearching(true);
    try {
      const r = await fetch(`/api/bookings?email=${encodeURIComponent(email)}`, { cache: "no-store" });
      const b = r.ok ? ((await r.json()).booking as BookingInfo | null) : null;
      if (!b) return setMiss(true);
      choose(b);
    } catch {
      setMiss(true);
    } finally {
      setSearching(false);
    }
  }

  let title = "Spelers toevoegen";
  let body: React.ReactNode = null;
  if (stage === "mode")
    body = (
      <>
        <div className="choices four">
          {(Object.keys(MODES) as (keyof typeof MODES)[]).map((m) => (
            <button
              key={m}
              className="tile choice"
              onClick={() => {
                setMode(m);
                setMiss(false);
                setStage(m === "other" ? "other" : "room");
              }}
            >
              <b>{MODES[m][0]}</b>
              <span className="sub">{MODES[m][1]}</span>
            </button>
          ))}
        </div>
      </>
    );
  if (stage === "room") {
    title = "Welke kamer?";
    body = (
      <>
        {list === null && <p className="note">Boekingen laden…</p>}
        <div className="choices four">
          {ROOMS.map((r) => {
            const x = bookingsFor(list, r, mode)[0];
            return (
              <button
                key={r}
                className="tile choice"
                disabled={!x}
                onClick={() => {
                  setRoom(r);
                  setStage("pick");
                }}
              >
                <b>{r}</b>
                <span className="sub">{x ? `${mode === "next" ? "Begint" : "Gestart"} ${hm(x.start)}` : "Geen boeking"}</span>
              </button>
            );
          })}
        </div>
        {list !== null && !list.length && <p className="note">Geen boekingen beschikbaar. Zoek op e-mailadres.</p>}
      </>
    );
  }
  if (stage === "pick") {
    title = "Welke boeking?";
    body = bookingsFor(list, room, mode).map((b) => (
        <button key={b.ref} className="guest" onClick={() => choose(b)}>
          <span className="t">{hm(b.start)}</span>
          <span>
            <b>{b.shortName}</b> · {b.players} spelers
            <br />
            <span className="e">{b.maskedEmail}</span>
          </span>
          <span className="tag">Kies</span>
        </button>
      ));
  }
  if (stage === "other") {
    title = "Boeking zoeken";
    body = (
      <div className="panel" style={{ maxWidth: 560 }}>
        <label htmlFor="plmail" className="note">
          E-mailadres van de boeker
        </label>
        <input
          type="email"
          id="plmail"
          autoComplete="off"
          inputMode="email"
          value={email}
          placeholder="naam@voorbeeld.nl"
          onChange={(e) => {
            setEmail(e.target.value.trim());
            setMiss(false);
          }}
        />
        <div className="tot">
          <span className="note">{miss ? "Geen boeking van vandaag op dit adres." : ""}</span>
          <button className="go" disabled={!EMAIL_RE.test(email) || searching} onClick={find}>
            Zoek
          </button>
        </div>
      </div>
    );
  }
  if (stage === "add" && booking) {
    title = "+ speler";
    const q = pq?.key === quoteKey ? pq.q : null;
    // Stepper capped by the room policy (Architect 2-6, Vault 4-7, Alchemist 4-6).
    const max = resolveRoomBounds(booking.room)?.max ?? (q && q.max) ?? booking.players + k;
    body = (
      <div className="panel" style={{ maxWidth: 620 }}>
        <span className="note">
          {booking.room} · {hm(booking.start)} · {booking.shortName} ({booking.maskedEmail})
        </span>
        <div className="line two-col" style={{ marginTop: 14 }}>
          <span>Nu: {booking.players} spelers</span>
          <b>{q?.ok ? eur(q.currentCents) : "–"}</b>
        </div>
        <div className="line" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto auto" }}>
          <span>Erbij</span>
          <button className="qb" aria-label="Minder" disabled={k <= 1} onClick={() => setK(k - 1)}>
            −
          </button>
          <b style={{ fontSize: 24, minWidth: 28, textAlign: "center" }}>{k}</b>
          <button className="qb" aria-label="Meer" disabled={booking.players + k >= max} onClick={() => setK(k + 1)}>
            +
          </button>
        </div>
        <div className="line two-col">
          <span>Wordt: {booking.players + k} spelers</span>
          <b>{q?.ok ? eur(q.newCents) : "–"}</b>
        </div>
        {!q ? (
          <p className="note">Prijs ophalen…</p>
        ) : q.ok && q.diffCents === 0 ? (
          // EUR 0 (e.g. same price tier, or floored): no card payment, confirm the change directly.
          <>
            <div className="tot">
              <div>
                <span className="note">Bijbetalen</span>
                <div className="amt">Geen bijbetaling</div>
              </div>
              <button
                className="go"
                disabled={committing}
                onClick={async () => {
                  setCommitting(true);
                  setCommitError(null);
                  try {
                    const r = await fetch("/api/players/commit", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({ hostId, location, bookingRef: booking.ref, add: k }),
                    });
                    const d = await r.json().catch(() => ({}));
                    if (!r.ok || !d.ok) {
                      setCommitError(d.error === "orders_disabled" || d.error === "DISABLED" ? "Wijzigen staat live nog uit." : "Wijzigen lukte niet. Probeer het opnieuw of meld het bij de balie.");
                      return;
                    }
                    onDone(`Boeking aangepast: ${booking.players} → ${booking.players + k} spelers`);
                    setStage("mode");
                    setMode(null);
                    setRoom(null);
                    setBooking(null);
                  } finally {
                    setCommitting(false);
                  }
                }}
              >
                {committing ? "Bezig…" : "Bevestig wijziging"}
              </button>
            </div>
            {commitError && <p className="note bad">{commitError}</p>}
          </>
        ) : q.ok && q.diffCents < 100 ? (
          <p className="note bad">Bedrag te laag voor de pin ({eur(q.diffCents)}). Gebruik Vrij bedrag in de winkelwagen of reken bij de balie af.</p>
        ) : q.ok ? (
          <div className="tot">
            <div>
              <span className="note">Bijbetalen</span>
              <div className="amt">{eur(q.diffCents)}</div>
            </div>
            <button
              className="go"
              onClick={() => {
                onAdd({
                  key: `players:${booking.ref}`,
                  itemId: 0,
                  players: { bookingRef: booking.ref, add: k },
                  priceCents: q.diffCents,
                  creditCents: null,
                  kind: "players",
                  label: `+${k} speler${k > 1 ? "s" : ""} · ${booking.room}`,
                  detail: `${hm(booking.start)} · ${booking.shortName} (${booking.players} → ${booking.players + k})`,
                });
                setStage("mode");
                setMode(null);
                setRoom(null);
                setBooking(null);
              }}
            >
              In winkelwagen
            </button>
          </div>
        ) : (
          <p className="note">
            {q.reason === "over_max"
              ? "Maximaal aantal spelers voor deze kamer bereikt."
              : q.reason === "multi_item"
                ? "Deze boeking heeft meerdere kamers. Laat dit via de balie of Vrij bedrag in de winkelwagen lopen."
                : q.reason === "unavailable"
                  ? `Prijs niet beschikbaar${q.message ? `: ${q.message}` : ""}.`
                  : `${booking.room} heeft geen prijs per speler in Quinbook.`}
          </p>
        )}
      </div>
    );
  }
  const crumbs = mode && stage !== "mode" ? `${MODES[mode][0]}${room && stage !== "room" && mode !== "other" ? ` › ${room}` : ""}` : "";
  return (
    <>
      <LiveLoader active={list === null && (stage === "room" || stage === "pick")} label="Boekingen ophalen | Fetching bookings" onRetry={() => setBookingsKey((n) => n + 1)} onClose={() => setStage("mode")} />
      <div className="top">
        <div>
          {stage !== "mode" && (
            <button className="back" onClick={back}>
              ‹ Terug
            </button>
          )}
          <h1 style={stage !== "mode" ? { marginTop: 16 } : undefined}>{title}</h1>
          {crumbs && <p className="note">{crumbs}</p>}
        </div>
      </div>
      {body}
    </>
  );
}

// Typing the number printed on the care card (primary entry; scanning is an extra). The code is the
// Quinbook iSku: 6 digits. A 7th key press is ignored (no error). Pasting works: spaces and other
// non-digits are stripped. A valid code shows the item first; the host confirms with "In winkelwagen".
const CODE_LEN = 6;
const toCode = (text: string) => text.replace(/\D/g, "").slice(0, CODE_LEN);

function CodeEntryModal({
  onClose,
  lookup,
  refresh,
  onSell,
}: {
  onClose: () => void;
  lookup: (sku: number) => { product: Product; variant: Variant } | null;
  refresh: () => Promise<void>;
  onSell: (found: { product: Product; variant: Variant }) => void;
}) {
  const [code, setCode] = useState("");
  const [miss, setMiss] = useState(false);
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ product: Product; variant: Variant } | null>(null);
  const setTyped = (c: string) => {
    setMiss(false);
    setCode(toCode(c));
  };
  async function submit() {
    const n = Number(code);
    if (!(n > 0)) return;
    let hit = lookup(n);
    if (!hit) {
      // Not in the copy on the tablet: fetch the catalogue once more (a new item may just be added).
      setBusy(true);
      await refresh();
      setBusy(false);
      hit = lookup(n);
    }
    if (hit) setFound(hit);
    else {
      setMiss(true);
      setCode("");
    }
  }
  const press = (k: string) => {
    if (found) return;
    if (k === "del") return setTyped(code.slice(0, -1));
    if (k === "ok") return void submit();
    setTyped(code + k); // toCode drops a 7th digit
  };
  useEffect(() => {
    // A hardware keyboard works too (handy when testing on a laptop). Typing into the field itself is
    // handled by its onChange, so only keys outside the field are caught here.
    const onKey = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.id === "codefield") {
        if (e.key === "Enter") press("ok");
        return;
      }
      if (/^\d$/.test(e.key)) press(e.key);
      else if (e.key === "Backspace") press("del");
      else if (e.key === "Enter") (found ? onSell(found) : press("ok"));
      else if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (found) {
    const { product, variant } = found;
    const soldOut = availableStock(variant) <= 0;
    return (
      <div className="modal" role="dialog" aria-label={product.name}>
        <div className="panel codepanel">
          <Swatch p={product} src={variant.imageUrl ?? product.imageUrl} className="pimg big" />
          <h2 style={{ marginTop: 14 }}>
            <Title name={product.name} />
            {variant.size ? ` · ${variant.size}` : ""}
          </h2>
          <p className="found">
            <b>{eur(variant.priceCents)}</b> <span className="isku">Code {variant.sku}</span>
          </p>
          <div className="row">
            <button className="ghost" onClick={() => (setFound(null), setCode(""))}>
              Andere code
            </button>
            <button className="go" onClick={() => onSell(found)}>
              {soldOut ? "Is op · melden" : "In winkelwagen"}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal" role="dialog" aria-label="Code van de care card">
      <div className="panel codepanel">
        <h2>Code invoeren</h2>
        {miss && <p className="bad">Onbekende code</p>}
        <input
          id="codefield"
          className="codedisplay"
          value={code}
          placeholder="______"
          inputMode="none"
          autoComplete="off"
          aria-label="Code"
          onChange={(e) => setTyped(e.target.value)}
          onPaste={(e) => {
            e.preventDefault();
            setTyped(e.clipboardData.getData("text"));
          }}
        />
        <div className="keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "ok"].map((k) =>
            k === "del" ? (
              <button key={k} className="ghost" aria-label="Wissen" onClick={() => press(k)}>
                ⌫
              </button>
            ) : k === "ok" ? (
              <button key={k} className="go" disabled={!code || busy} onClick={() => press(k)}>
                {busy ? "…" : "OK"}
              </button>
            ) : (
              <button key={k} className="ghost digit" onClick={() => press(k)}>
                {k}
              </button>
            ),
          )}
        </div>
        <button className="ghost" style={{ width: "100%" }} onClick={onClose}>
          Annuleren
        </button>
      </div>
    </div>
  );
}

// Escape hatch for exceptions (e.g. a booking on another day): amount in cents on a keypad,
// VAT 9% or 21%, mandatory note. Booked on Quinbook item "Vrij bedrag 9%" / "Vrij bedrag 21%"
// with the line price via manualAdjustment; the note goes in internalInfo with the host. No commission.
function FreeAmountModal({
  onClose,
  onAdd,
  initial,
}: {
  onClose: () => void;
  onAdd: (amountCents: number, vat: 9 | 21, note: string) => void;
  initial?: { amountCents: number; vat: 9 | 21; note: string };
}) {
  const [digits, setDigits] = useState(initial ? String(initial.amountCents) : "");
  const [vat, setVat] = useState<9 | 21>(initial?.vat ?? 9);
  const [note, setNote] = useState(initial?.note ?? "");
  const cents = Number(digits || "0");
  const ok = cents >= 100 && note.trim().length >= 3;
  const press = (k: string) => {
    if (k === "del") return setDigits((d) => d.slice(0, -1));
    setDigits((d) => (d + k).replace(/^0+/, "").slice(0, 6));
  };
  return (
    <div className="modal" role="dialog" aria-label="Vrij bedrag">
      <div className="panel codepanel" style={{ maxWidth: 520 }}>
        <h2>Vrij bedrag</h2>
        <div className="codedisplay">{eur(cents)}</div>
        <div className="keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "00"].map((k) => (
            <button key={k} className="ghost digit" aria-label={k === "del" ? "Wissen" : undefined} onClick={() => press(k)}>
              {k === "del" ? "⌫" : k}
            </button>
          ))}
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          {([9, 21] as const).map((r) => (
            <button key={r} className={vat === r ? "go" : "ghost"} style={{ minHeight: 52 }} onClick={() => setVat(r)}>
              {r}% btw
            </button>
          ))}
        </div>
        <input type="text" id="fnote" autoComplete="off" placeholder="Notitie (verplicht)" value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        <div className="row" style={{ marginTop: 14 }}>
          <button className="ghost" onClick={onClose}>
            Annuleren
          </button>
          <button className="go" disabled={!ok} onClick={() => onAdd(cents, vat, note.trim())}>
            In winkelwagen
          </button>
        </div>
      </div>
    </div>
  );
}

// Pickup (Rik, 2026-12-10): paid online orders to hand over at the desk. No prices. "Meegegeven"
// records the handover in Sherlocked OS; stock is never touched.
type PickupLineView = { iOrderItem: number; sku: number; name: string; size: string | null; open: number };
type PickupOrderView = { iOrder: number; date: string; shortName: string; maskedEmail: string; unpaid?: boolean; lines: PickupLineView[] };
function PickupView({ hostId, flash }: { hostId: string; flash: (t: string) => void }) {
  const [orders, setOrders] = useState<PickupOrderView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<PickupOrderView | null>(null);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    fetch("/api/pickup", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { orders?: PickupOrderView[]; error?: string; since?: string | null }) => {
        setError(d.error === "guest_data_locked" ? "Pickup staat uit: toegang niet beveiligd" : d.error ? "Pickup niet beschikbaar" : null);
        setOrders(d.orders ?? []);
      })
      .catch(() => setError("Geen verbinding"));
  }, []);
  useEffect(load, [load]);
  const today = new Date().toISOString().slice(0, 10);
  const label = (d: string) => (d.slice(0, 10) === today ? `Vandaag ${d.slice(11, 16)}` : new Date(d).toLocaleDateString("nl-NL", { day: "numeric", month: "short" }));

  if (sel) {
    const chosen = sel.lines.filter((l) => (qty[l.iOrderItem] ?? 0) > 0);
    const give = async () => {
      if (sel.unpaid && !window.confirm("Nog niet betaald. Toch meegeven?")) return;
      setBusy(true);
      const res = await fetch("/api/pickup/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectId: crypto.randomUUID(), iOrder: sel.iOrder, hostId, lines: chosen.map((l) => ({ iOrderItem: l.iOrderItem, qty: qty[l.iOrderItem] })) }),
      }).catch(() => null);
      setBusy(false);
      const d = res ? await res.json().catch(() => ({})) : {};
      if (!res?.ok) return flash(d.error === "pickup_store_missing" ? "Ophalen kan nog niet worden opgeslagen (OS)" : d.error === "too_many" || d.error === "not_open" ? "Al meegegeven of gewijzigd" : "Meegeven lukt niet");
      flash(`Meegegeven: ${chosen.map((l) => `${qty[l.iOrderItem]}x ${l.name}${l.size ? ` · ${l.size}` : ""}`).join(", ")}`);
      setSel(null);
      setQty({});
      load();
    };
    return (
      <>
        <button className="ghost" onClick={() => setSel(null)}>
          ‹ Terug
        </button>
        <h1>{sel.shortName}</h1>
        <p className="note">
          {label(sel.date)}
          {sel.unpaid && <span className="tag warn"> Nog betalen</span>}
        </p>
        <div className="pickuplines">
          {sel.lines.map((l) => {
            const n = qty[l.iOrderItem] ?? 0;
            return (
              <div key={l.iOrderItem} className="pickupline">
                <span>
                  <b>{l.name}</b>
                  {l.size ? ` · ${l.size}` : ""}
                  <br />
                  <span className="isku">Code {l.sku}</span>
                </span>
                <span className="qty">
                  <button className="ghost" disabled={n <= 0} onClick={() => setQty({ ...qty, [l.iOrderItem]: n - 1 })}>
                    −
                  </button>
                  <b>
                    {n}/{l.open}
                  </b>
                  <button className="ghost" disabled={n >= l.open} onClick={() => setQty({ ...qty, [l.iOrderItem]: n + 1 })}>
                    +
                  </button>
                </span>
              </div>
            );
          })}
        </div>
        <p className="actions">
          <button className="go" disabled={!chosen.length || busy} onClick={give}>
            Meegegeven
          </button>
        </p>
      </>
    );
  }
  return (
    <>
      <LiveLoader active={orders === null && !error} label="Bestellingen ophalen | Fetching orders" onRetry={load} />
      <h1>Pickup</h1>
      {error && <p className="note">{error}</p>}
      {orders && !orders.length && !error && <p className="note">Niets op te halen.</p>}
      {orders?.map((o) => (
        <button
          key={o.iOrder}
          className="guest"
          onClick={() => {
            setSel(o);
            setQty(Object.fromEntries(o.lines.map((l) => [l.iOrderItem, l.open])));
          }}
        >
          <span className="t">{label(o.date)}</span>
          <span>
            <b>{o.shortName}</b>
            <br />
            <span className="e">{o.lines.map((l) => `${l.open}x ${l.name}${l.size ? ` · ${l.size}` : ""}`).join(", ")}</span>
          </span>
          <span className={`tag ${o.unpaid ? "warn" : ""}`}>{o.unpaid ? "Nog betalen" : "Open"}</span>
        </button>
      ))}
    </>
  );
}
