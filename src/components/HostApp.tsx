"use client";

import { SoloArt } from "./SoloArt";
import { SoloSteps } from "./SoloSteps";
import { SoloStatusContext, useSoloMonitor, useSoloStatus } from "./useSoloStatus";
import { isLowBattery, isRecent, isSilent, readingTime, soloAlert, soloLabel, type ReaderLive } from "@/lib/solo-light";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  LOCATIONS,
  MAX_PAYMENT_ATTEMPTS,
  ROOMS,
  VOUCHER_VALIDITY_MONTHS,
  hostsForLetter,
  loginLetters,
  visibleCategories,
  type AppCategoryId,
  type Host,
  type LocationId,
  VOUCHER_CARDS,
} from "@/config/app";
import type { Catalogue, Product, Variant } from "@/lib/catalogue/types";
import { availableStock, findVariantBySku, productInStock } from "@/lib/catalogue/types";
import { parseScanCode } from "@/lib/scan";
import dynamic from "next/dynamic";
import { isSize } from "@/lib/catalogue/build";
import { bookingsFor, eur, eurShort, maskEmail, shortDeviceName, titleLines } from "@/lib/format";
import { TEXT, type Lang } from "@/lib/i18n";
import { pick, UiLangContext, useL, useUiLang, type Pick2 } from "@/lib/ui-lang";
import { enrolView, gateInfoFrom, mergeGateInfo, type GateInfo } from "@/lib/gate-refusal";
import { IDLE_DEFAULT_MINUTES, idleState } from "@/lib/idle";
import { railLocked } from "@/lib/rail";
import { failedOutcome } from "@/lib/pay-outcome";
import { parseEuroCents, TIP_CONFIRM_CENTS, TIP_MAX_CENTS } from "@/lib/order/tip";
import { HelpModal } from "./HelpModal";
import { PricesIntro } from "./PricesIntro";
import { CompanyFields, emptyInvoice, invoiceBody, invoiceCompanyBody, invoiceEmailOk, InvoiceFields, InvoiceStatus, OpenInvoices, type InvoiceForm, type PublicInvoice } from "./Invoice";
import type { Quote, QuoteProblem } from "@/lib/order/quote";
import { type BookingInfo, type PlayersQuote } from "@/lib/players";
import { useCatalogue } from "./useCatalogue";
import { LiveLoader } from "./LiveLoader";
import { recipientLabel, RoundFlow, roundLabel, type RoundSale, type RoundUi } from "./RoundFlow";
import type { RoundRefusal } from "@/lib/rounds/types";
import { AppFooter, AppMenu } from "./AppFooter";
import { applyTheme, loadHostPrefs, saveHostPrefs, type Theme } from "@/lib/host-prefs";
import { hardRefresh, outdatedBuild, setAppBusy, setResumeWriter, updateNow } from "./ServiceWorker";
import { parseResume, RESUME_KEY } from "@/lib/app-version";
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
  kind: "voucher" | "merch" | "players" | "free" | "giveaway" | "tip";
  /** The tab the item was added from (Tote bag is in Clothing and Shop; OS counts it there). */
  category?: AppCategoryId;
  label: string;
  detail: string;
};

type GuestButton = { ref: string; shortName: string; maskedEmail: string; room: string; start: string; when: "done" | "now" | "next"; players?: number };
type Recipient = { type: "guest"; guest: GuestButton } | { type: "email"; email: string; name: string };
type PaidVoucher = { code: string; creditCents: number; validUntil: string | null };
type PublicSale = { id: string; status: string; attempt: number; recipient: string | null; vouchers: PaidVoucher[]; lastError: string | null; provider?: "pending" | "successful" | "failed" | null; invoice?: PublicInvoice | null; roundMail?: "sent" | "failed" | null };
type Paid = { vouchers: PaidVoucher[]; recipient: string | null; merch: boolean; players: boolean; free: boolean; nothingPaid?: boolean; tipCents?: number; saleId?: string; invoice?: PublicInvoice | null; round?: RoundSale; roundMail?: "sent" | "failed" | null };

/** After this long without a final state, the pay screen offers "Controleer betaling". */
const PAY_CHECK_AFTER_PAID_MS = 10_000;
const PAY_CHECK_AFTER_MS = 120_000;

type Step = null | "guest" | "pay" | "nopay" | "fail" | "done" | "repair" | "unknown";
type GuestStage = "mode" | "room" | "pick" | "other" | "confirm";
/** Fail screen: how many card declines SumUp reported (0: another reason, no "other card" line). */
type FailInfo = { declines: number };
/** Cart lines that create a Quinbook order, so need a guest with CART_GUEST_REQUIRED (not Players, not a tip). */
const GUEST_KINDS = new Set(["voucher", "merch", "free", "giveaway"]);
type Terms = { itemId: number; creditCents: number; priceCents: number; label: string; step: number };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const toInput = (l: CartLine) =>
  l.kind === "tip"
    ? { type: "tip", amountCents: l.priceCents }
    : l.players
    ? { type: "players", bookingRef: l.players.bookingRef, add: l.players.add, priceCents: l.priceCents }
    : l.free
      ? { type: "free", id: l.key.slice(5), amountCents: l.priceCents, vat: l.free.vat, note: l.free.note }
      : { type: "item", itemId: l.itemId, qty: l.qty, priceCents: l.priceCents, ...(l.category ? { category: l.category } : {}), ...(l.kind === "giveaway" ? { giveaway: true } : {}) };
const hm = (iso: string) => new Date(iso).toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" });
const validUntilLabel = (lang: Lang = "nl") => {
  const d = new Date();
  d.setMonth(d.getMonth() + VOUCHER_VALIDITY_MONTHS);
  return d.toLocaleDateString(lang === "en" ? "en-GB" : "nl-NL", { day: "numeric", month: "long", year: "numeric" });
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
  gate?: "enrol";
  /** Why the gate refused (401): this address is not on the IP whitelist, or no whitelist and no code yet. */
  gateInfo?: GateInfo | null;
  ordersEnabled: boolean;
  testPayment?: boolean;
  pickup?: boolean;
  /** Tips ("Fooi"), TIPS_ENABLED on the server. */
  tips?: boolean;
  /** "Factuur mailen naar..." in the cart (INVOICE_EMAIL_ENABLED). */
  invoiceEmail?: boolean;
  /** Every product sale tied to a guest (CART_GUEST_REQUIRED): the guest picker before checkout. */
  cartGuest?: boolean;
  /** "Nog een ronde?" in Players (ROUTE2_ENABLED). */
  route2?: boolean;
  /** The location the host list is for. */
  location?: LocationId;
  scanEnabled?: boolean;
  /** Idle logout in minutes (default 9). */
  idleMinutes?: number;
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
/** The open Solo list reads itself again this often. */
const SOLO_LIST_POLL_MS = 10_000;
type PairedReader = { id: string; name: string; status: string; model: string | null; live?: ReaderLive; usedBy?: string | null };
function readStoredReader(): ChosenReader | null {
  try {
    const r = JSON.parse(localStorage.getItem(READER_KEY) ?? "null");
    return r && typeof r.id === "string" ? r : null;
  } catch {
    return null;
  }
}

const LOCATION_KEY = "aftersales:location";

/**
 * Where this iPad stands. Chosen once with ?location=alchemist or in Instellingen › Locatie, remembered
 * on the device; otherwise the server's default. `ready` is false until the device has been read, so
 * the host list is never fetched for the wrong location (bug 2026-12-15: the Alchemist iPad, installed
 * without ?location, showed the Beurs hosts).
 */
function useLocation(defaultLocation: LocationId | undefined) {
  const [chosen, setChosen] = useState<LocationId | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const fromUrl = new URLSearchParams(window.location.search).get("location");
    try {
      if (fromUrl === "beurs" || fromUrl === "alchemist") localStorage.setItem(LOCATION_KEY, fromUrl);
      const stored = localStorage.getItem(LOCATION_KEY);
      if (stored === "beurs" || stored === "alchemist") setChosen(stored);
    } catch {
      /* ignore */
    }
    setReady(true);
  }, []);
  const choose = (l: LocationId) => {
    try {
      localStorage.setItem(LOCATION_KEY, l);
    } catch {
      /* this session only */
    }
    setChosen(l);
  };
  return { location: chosen ?? defaultLocation ?? ("beurs" as LocationId), chosen, ready, choose };
}

export default function HostApp() {
  const [config, setConfig] = useState<Config | null>(null);
  const { catalogue, fetchedAt, error: catError, errorKind: catErrorKind, gateInfo: catGateInfo, loading, refresh } = useCatalogue(config?.dataMode ?? null);
  const { location, chosen: chosenLocation, ready: locationReady, choose: chooseLocation } = useLocation(config?.defaultLocation);

  const [host, setHost] = useState<Host | null>(null);
  const [letter, setLetter] = useState<string | null>(null);
  const [view, setView] = useState<AppCategoryId | "cart" | "pickup" | "tip">("vouchers");
  const [prod, setProd] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [terms, setTerms] = useState<Terms | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [step, setStep] = useState<Step>(null);
  const [lang, setLang] = useState<Lang>("nl"); // guest language in the voucher flow (own switch)
  const [uiLang, setUiLang] = useState<Lang>("nl"); // host UI language (menu, remembered per host)
  const L = pick(uiLang);
  const [theme, setTheme] = useState<Theme>("dark");
  useEffect(() => applyTheme(theme), [theme]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatLog, setChatLog] = useState<number[]>([]);
  const [showPrices, setShowPrices] = useState(false);
  // One-time introduction of the room prices and NL | EN (Rik, 2026-12-30), per host on this iPad. The ref
  // also remembers it while the app is open, so blocked storage never shows it again after every sale.
  const [introOpen, setIntroOpen] = useState(false);
  const introSeen = useRef(new Set<string>());
  const [confirmOut, setConfirmOut] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [testPaying, setTestPaying] = useState(false);
  // Idle logout (Rik, 2026-12-11): seconds left while the 30 s warning shows, else null.
  const [idleWarn, setIdleWarn] = useState<number | null>(null);
  const lastActivity = useRef(Date.now());
  const idleBusy = useRef(false);
  // Paid screen: the invoice is still being sent (no idle logout, "Klaar, uitloggen" waits).
  const [invoiceWaiting, setInvoiceWaiting] = useState(false);
  const idleReset = useRef<() => void>(() => {});
  // Confirmations hide by themselves; refusals and errors stay until tapped away (Rik, 2026-12-15).
  const [toast, setToast] = useState<{ text: string; error: boolean } | null>(null);
  const [quoteProblems, setQuoteProblems] = useState<{ quote: Quote } | null>(null);
  const [checking, setChecking] = useState(false);
  const [reader, setReader] = useState<ChosenReader | null>(null);
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [readerModal, setReaderModal] = useState<null | "show" | "required">(null);
  // The Solo refused the amount (Rik's EUR 1 test, 2026-12-15): off/empty, or a payment still open on it.
  // Pay screen vs SumUp: "paid" as soon as SumUp says paid (never "laat de gast pinnen" then), "check" when
  // no final state follows in time; then the host gets "Controleer betaling" (re-reads SumUp now).
  const [payCheck, setPayCheck] = useState<null | { kind: "paid" | "check"; paidSince?: number; at?: string }>(null);
  const pollNow = useRef<(() => void) | null>(null);
  const [stuckAt, setStuckAt] = useState<string | null>(null);
  const [soloProblem, setSoloProblem] = useState<null | { kind: "reader_offline" | "reader_busy"; retry: () => void }>(null);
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
  // "Nog een ronde?": the open booking screen, and the round that is being paid. A sale of its own, next to
  // the cart: one payment over two Quinbook orders is not proven yet (docs/streams/upsell.md, P12).
  const [roundUi, setRoundUi] = useState<RoundUi | null>(null);
  const [roundSale, setRoundSale] = useState<RoundSale | null>(null);
  /** The slot is being booked; the amount is not on the Solo yet. */
  const [reserving, setReserving] = useState(false);
  useEffect(() => setAppBusy(cart.length > 0 || step === "pay" || !!roundUi), [cart.length, step, roundUi]);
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
    if (list && !list.length && guestMem.current === null) flash(L("Gastenlijst uit of leeg. Kies ander e-mailadres.", "Guest list off or empty. Choose another email address."), "error");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchGuests, uiLang]);
  const [recipient, setRecipient] = useState<Recipient | null>(null);
  const [custom, setCustom] = useState("");

  // payment
  const [attempt, setAttempt] = useState(1);
  // Why the payment did not go through (fail screen). Only real declines mention another card.
  const [failInfo, setFailInfo] = useState<FailInfo>({ declines: 0 });
  // Host tapped Annuleer: a FAILED result that arrives meanwhile is this cancel, never a decline.
  const cancellingRef = useRef(false);
  const [paid, setPaid] = useState<Paid | null>(null);
  // "Factuur mailen naar..." (null: closed). Sent with the sale; the invoice itself follows after booking.
  const [invoice, setInvoice] = useState<InvoiceForm | null>(null);
  // Guest mode: the quote said EUR 0.00 (giveaways only); after the guest is chosen, confirm without the Solo.
  const noPayAfterGuest = useRef(false);
  const saleRef = useRef<{ id: string; clientSaleId: string } | null>(null);

  useEffect(() => {
    // Stale-while-revalidate: show the last good config (host names) at once, then replace it with a
    // fresh one from the server. Cold L1nda reads take seconds; the login screen must not wait for them.
    // Host names only (no guest data). No connection and nothing stored: an error, never demo names.
    // The list belongs to this iPad's location: ?location= goes to the server, and a stored list of
    // another location is not shown.
    if (!locationReady) return;
    let stored: Config | null = null;
    try {
      stored = JSON.parse(localStorage.getItem(CONFIG_KEY) ?? "null");
    } catch {
      /* ignore */
    }
    if (stored && chosenLocation && stored.location && stored.location !== chosenLocation) stored = null;
    if (stored && Array.isArray(stored.hosts) && stored.hosts.length) setConfig(stored);
    fetch(chosenLocation ? `/api/config?location=${chosenLocation}` : "/api/config", { cache: "no-store" })
      .then(async (r) => {
        // Any gate refusal (401, or 503 while the whitelist is empty/unreadable): the blocked screen.
        const gateInfo = r.status === 401 || r.status === 503 ? gateInfoFrom(r.status, await r.clone().json().catch(() => ({}))) : null;
        if (gateInfo) {
          if (r.status === 401) clearDeviceData(); // revoked or never enrolled: no host list or catalogue left on the device
          return { hosts: [], defaultLocation: "beurs", dataMode: "live", ordersEnabled: false, gate: "enrol", gateInfo } as Config;
        }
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
  }, [locationReady, chosenLocation]);

  const T = TEXT[lang];
  const hosts = config?.hosts ?? [];
  const cats = useMemo(() => visibleCategories(host, location), [host, location]);
  const cartCount = cart.reduce((a, l) => a + l.qty, 0);
  const cartTotal = cart.reduce((a, l) => a + l.qty * l.priceCents, 0);
  const hasVoucher = cart.some((l) => l.kind === "voucher");

  function loginAs(h: Host) {
    setHost(h);
    const prefs = loadHostPrefs(h.id); // language and light/dark, remembered per host
    setLang(prefs.lang);
    setUiLang(prefs.lang);
    setTheme(prefs.theme);
    setIntroOpen(!prefs.pricesIntroSeen && !introSeen.current.has(h.id));
    void refresh(); // fresh prices, stock and items for every shift
    void fetchGuests(); // warm the server cache and keep today's guests in memory
  }

  // Self-update (Rik, 2026-12-16): before the reload, note the logged-in host (and the cart when a
  // refused sale triggered it) in sessionStorage; after the reload, log the host in again.
  const live = useRef<{ host: Host | null; cart: CartLine[] }>({ host: null, cart: [] });
  live.current = { host, cart };
  useEffect(() => {
    setResumeWriter((keepCart) => {
      const h = live.current.host;
      if (!h) return;
      sessionStorage.setItem(RESUME_KEY, JSON.stringify({ hostId: h.id, cart: keepCart ? live.current.cart : undefined, at: Date.now() }));
    });
    return () => setResumeWriter(null);
  }, []);
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || host || !hosts.length) return;
    resumed.current = true;
    let note: ReturnType<typeof parseResume> = null;
    try {
      note = parseResume(sessionStorage.getItem(RESUME_KEY), Date.now());
      sessionStorage.removeItem(RESUME_KEY);
    } catch {
      /* private mode: no resume */
    }
    const h = note && hosts.find((x) => x.id === note!.hostId);
    if (!note || !h) return;
    loginAs(h);
    if (note.cart?.length) {
      setCart(note.cart as CartLine[]);
      setView("cart");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hosts, host]);

  /** A refused sale or quote: an outdated tablet refreshes itself and keeps the cart. True when it does. */
  async function refreshIfOutdated(): Promise<boolean> {
    const liveBuild = await outdatedBuild();
    if (!liveBuild) return false;
    flash(L("Nieuwe versie beschikbaar. De app wordt ververst.", "New version available. The app is refreshing."));
    window.setTimeout(() => void updateNow(liveBuild, true), 1500);
    return true;
  }

  const flash = useCallback((t: string, kind: "ok" | "error" = "ok") => {
    const next = { text: t, error: kind === "error" };
    setToast(next);
    if (!next.error) window.setTimeout(() => setToast((cur) => (cur === next ? null : cur)), 1600);
  }, []);

  async function startTestPayment() {
    setTestPaying(true);
    try {
      await runTestPayment();
    } finally {
      setTestPaying(false);
    }
  }

  async function runTestPayment() {
    const res = await fetch("/api/test-payment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ hostId: host?.id, location, readerId: reader?.id }),
    }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    if (data?.error === "reader_offline" || data?.error === "reader_busy") return setSoloProblem({ kind: data.error, retry: () => void startTestPayment() });
    if (!res?.ok) return flash(data?.error === "rate_limited" ? L("Even wachten: één testbetaling per minuut", "Please wait: one test payment per minute") : L("Testbetaling lukt niet", "Test payment failed"), "error");
    flash(L("Testbetaling € 1 staat op de Solo", "Test payment €1 is on the Solo"));
    const id = data.payment.id as string;
    for (let i = 0; i < 90; i++) {
      await new Promise((r) => setTimeout(r, 2000));
      const p = await fetch(`/api/test-payment/${id}`, { cache: "no-store" })
        .then((r) => r.json())
        .catch(() => null);
      const st = p?.payment?.status;
      if (st === "refunded") return flash(L("Testbetaling gelukt en teruggestort", "Test payment succeeded and refunded"));
      if (st === "refund_failed") return alert(L("Testbetaling gelukt, maar terugstorten mislukt. Stort € 1 handmatig terug in SumUp.", "Test payment succeeded, but the refund failed. Refund €1 manually in SumUp."));
      if (st === "failed") return flash(L("Testbetaling geweigerd of geannuleerd", "Test payment declined or cancelled"), "error");
    }
    flash(L("Testbetaling: geen uitslag. Kijk in SumUp.", "Test payment: no result. Check SumUp."), "error");
  }

  // Not while the Solo picker is open: first the Solo, then the introduction.
  const showIntro = introOpen && readerModal === null;
  function closeIntro() {
    setIntroOpen(false);
    if (!host) return;
    introSeen.current.add(host.id);
    saveHostPrefs(host.id, { pricesIntroSeen: true });
  }

  // ---- idle logout ----
  // Never during a payment on the Solo or a test payment; the full time starts again afterwards.
  idleBusy.current = step === "pay" || testPaying || invoiceWaiting;
  const idleLimitMs = (config?.idleMinutes ?? IDLE_DEFAULT_MINUTES) * 60_000;
  // The Solo lamp on Settings (Rik, 2026-12-30): one status for this iPad's Solo, read in the background
  // while a host is logged in; paused during a payment. Shared with the menu row and the Solo modal.
  const solo = useSoloMonitor(reader?.id ?? null, { background: !!host, paused: step === "pay" || testPaying });
  useEffect(() => {
    if (!host) {
      setIdleWarn(null);
      return;
    }
    lastActivity.current = Date.now();
    let warned = false;
    const touch = () => {
      lastActivity.current = Date.now();
      if (warned) {
        warned = false;
        setIdleWarn(null);
      }
    };
    // Wall-clock check, also right when the app returns from the background or the iPad wakes up.
    const check = () => {
      if (idleBusy.current) lastActivity.current = Date.now();
      const st = idleState(Date.now(), lastActivity.current, idleLimitMs, idleBusy.current);
      if (st.phase === "expired") {
        warned = false;
        setIdleWarn(null);
        idleReset.current();
      } else if (st.phase === "warn") {
        warned = true;
        setIdleWarn(st.secondsLeft);
      } else if (warned) {
        warned = false;
        setIdleWarn(null);
      }
    };
    const opts = { capture: true, passive: true } as const;
    const acts = ["pointerdown", "touchstart", "keydown"] as const;
    acts.forEach((e) => window.addEventListener(e, touch, opts));
    const onVisible = () => document.visibilityState === "visible" && check();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("pageshow", check);
    window.addEventListener("focus", check);
    const id = window.setInterval(check, 1000);
    return () => {
      acts.forEach((e) => window.removeEventListener(e, touch, opts));
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("pageshow", check);
      window.removeEventListener("focus", check);
      window.clearInterval(id);
    };
  }, [host, idleLimitMs]);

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
    setUiLang("nl");
    setTheme("dark"); // login screens are always the house default
    setChatOpen(false);
    setChatLog([]);
    setShowPrices(false);
    setIntroOpen(false);
    setConfirmOut(false);
    setQuoteProblems(null);
    setRecipient(null);
    setCustom("");
    setInvoice(null);
    setPaid(null);
    setRoundUi(null);
    setRoundSale(null);
    setAttempt(1);
    setMenuOpen(false);
    saleRef.current = null;
  }
  idleReset.current = reset;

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
      flash(L(`${line.label} toegevoegd`, `${line.label} added`));
      setBump((n) => n + 1);
    } else setFly({ id: Date.now(), text: L(`${line.label} toegevoegd`, `${line.label} added`) });
  }

  function chooseVoucher(p: Product) {
    const v = p.variants[0];
    const credit = v.creditCents ?? 0;
    const label = p.category === "test" ? `${p.name} ${eurShort(credit)}` : `Voucher ${eurShort(credit)}`;
    const line = { itemId: v.itemId, priceCents: v.priceCents, creditCents: credit, kind: "voucher" as const, label, detail: L(`Tegoed ${eurShort(credit)}, voorwaarden akkoord`, `Credit ${eurShort(credit)}, terms agreed`) };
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
      label: giveaway ? L(`${name} · weggeven`, `${name} · giveaway`) : name,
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
      if (sku === null) return setScanError(L("Dit is geen Sherlocked-kaartje. Typ de code of tik het artikel aan.", "This is not a Sherlocked card. Type the code or tap the item."));
      if (!sellByCode(sku)) setScanError(L(`Onbekende code (${sku}). Controleer de kaart, of vernieuw de catalogus.`, `Unknown code (${sku}). Check the card, or refresh the catalogue.`));
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [catalogue, cats, cart, agreed],
  );

  // Re-check price and stock on the server right before payment.
  async function checkout() {
    if (invoice && !invoiceEmailOk(invoice)) return flash(L("Vul een geldig e-mailadres in voor de factuur, of kies “Geen factuur”.", "Enter a valid email address for the invoice, or choose “No invoice”."), "error");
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
      // CART_GUEST_REQUIRED: every product sale is tied to a guest, chosen before checkout (Rik, 2026-12-16).
      const needGuest = hasVoucher || (!!config?.cartGuest && cart.some((l) => GUEST_KINDS.has(l.kind)));
      noPayAfterGuest.current = !!quote.noPayment;
      // Giveaway only: EUR 0.00, confirmed without the card reader.
      if (quote.noPayment && !needGuest) {
        saleRef.current = null;
        return setStep("nopay");
      }
      // Something to pay: this tablet must have its own reader.
      if (!quote.noPayment && !reader) return setReaderModal("required");
      if (needGuest) {
        setGs("mode");
        setGmode(null);
        setGroom(null);
        setRecipient(null);
        setStep("guest");
        void loadGuests();
      } else startPayment();
    } catch {
      flash(L("Geen verbinding. Probeer het opnieuw.", "No connection. Please try again."), "error");
    } finally {
      setChecking(false);
    }
  }

  function applyQuote(quote: Quote) {
    // Take the server's prices; drop or cap lines that are not available.
    setCart((c) =>
      c.flatMap((l) => {
        const probs = quote.problems.filter((p) => p.key === l.key);
        const drop = ["not_found", "out_of_stock", "not_allowed", "tip_invalid", "booking_not_found", "players_over_max", "players_no_price", "players_unavailable", "free_invalid", "invalid_qty", "tax_unknown"];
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
  /** Where the host goes after a payment that did not happen: the round's booking screen, or the cart. */
  function leavePay() {
    setStep(null);
    setReserving(false);
    if (!roundSale) setView("cart");
  }

  function roundRefused(why: RoundRefusal | "failed" | "coupon_failed") {
    const text = {
      slot_gone: L("Net weg. Kies een andere tijd.", "Just taken. Choose another time."),
      no_host: L("Er is geen host meer op deze tijd. Kies een andere tijd.", "There is no host for this time any more. Choose another time."),
      players: L("Deze kamer kan niet met dit aantal spelers.", "This room does not take this number of players."),
      roster_unavailable: L("Rooster niet bereikbaar. Probeer het zo opnieuw.", "Roster not available. Please try again shortly."),
      unavailable: L("Quinbook niet bereikbaar. Probeer het zo opnieuw.", "Quinbook not available. Please try again shortly."),
      coupon_failed: L("Korting lukt niet. Meld het de manager.", "The discount does not work. Tell the manager."),
      failed: L("Boeken lukt niet. Er is niets afgeschreven. Probeer het opnieuw.", "Booking failed. Nothing was charged. Please try again."),
    }[why];
    setRoundUi((u) => u && { ...u, offer: null });
    flash(text, "error");
  }

  /** Quinbook calculated another price: back to the guest's screen with the new price, Book again. */
  const roundRepriced = (newPriceCents: number) => setRoundUi((u) => (u?.offer ? { ...u, offer: { ...u.offer, newPriceCents } } : u));

  function startPayment(round: RoundSale | null = null) {
    setToast(null); // an earlier "Niet geboekt" must not stay over this payment
    setRoundSale(round);
    setReserving(!!round && !!config?.ordersEnabled);
    setPayCheck(null);
    setStuckAt(null);
    setAttempt(1);
    setStep("pay");
    saleRef.current = null;
    if (config?.ordersEnabled) void startLiveSale(round);
  }

  async function startLiveSale(round: RoundSale | null = null) {
    const to = round ? round.recipient : recipient;
    const clientSaleId = saleRef.current?.clientSaleId ?? crypto.randomUUID();
    const body = {
      clientSaleId,
      hostId: host!.id,
      location,
      lines: round ? [round.line] : cart.map(toInput),
      readerId: reader?.id,
      recipient: to ? (to.type === "guest" ? { type: "guest", guestRef: to.guest.ref } : { type: "email", email: to.email, name: to.name }) : undefined,
      // Guest mode: only the company fields (the email is the guest's); otherwise the typed address.
      invoice: round || !config?.invoiceEmail || !invoice || !cart.some((l) => l.kind !== "tip") ? undefined : config.cartGuest ? invoiceCompanyBody(invoice) : invoiceBody(invoice),
    };
    try {
      const res = await fetch("/api/sales", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setStep(null);
        setReserving(false);
        if (!round) setView("cart");
        // Refused because this tablet runs an old version (e.g. no guest step yet): refresh, keep the cart.
        if (res.status !== 401 && (await refreshIfOutdated())) return;
        if (data?.error === "reader_required" || data?.error === "unknown_reader") {
          setReaderModal("required");
          return flash(L("Pinapparaat niet gekoppeld of niet bereikbaar. Kies het pinapparaat opnieuw.", "Card reader not connected or not reachable. Choose the card reader again."), "error");
        }
        if (res.status === 401) return window.location.reload(); // iPad no longer enrolled: back to the code screen
        if (data?.error === "reader_offline" || data?.error === "reader_busy") return setSoloProblem({ kind: data.error, retry: () => startPayment(round) });
        if (round) {
          const problem = data?.error === "quote_failed" ? (data.problems as QuoteProblem[] | undefined)?.[0] : null;
          if (problem?.reason === "price_changed") return roundRepriced(problem.priceCents);
          if (problem?.reason === "round_unavailable") return roundRefused(problem.why);
          if (data?.error === "round_failed") return data.reason === "price_changed" ? roundRepriced(data.priceCents) : roundRefused(data.reason);
          if (data?.error === "not_bookable" && data.reason === "round_not_bookable") return flash(L("Nog een ronde boeken staat uit. Meld het de manager.", "Booking another round is switched off. Tell the manager."), "error");
          if (data?.error === "unknown_guest") return flash(L("Deze gast heeft geen e-mailadres. Kies “Andere gast”.", "This guest has no email address. Choose “Another guest”."), "error");
        }
        if (data?.error === "payment_misconfigured") return flash(L("Afrekenen is niet goed ingesteld. Meld het de manager.", "Checkout is not set up correctly. Tell the manager."), "error");
        if (data?.error === "recipient_required") return flash(L("Kies eerst de gast.", "Choose the guest first."), "error");
        if (data?.error === "invalid_name") return flash(L("Vul de naam van de gast in.", "Enter the guest's name."), "error");
        if (typeof data?.error === "string" && data.error.startsWith("invoice_"))
          return flash(
            data.error === "invoice_email"
              ? L("Het e-mailadres voor de factuur klopt niet.", "The invoice email address is not valid.")
              : data.error === "invoice_vat"
                ? L("Het btw-nummer klopt niet (bijv. NL123456789B01).", "The VAT number is not valid (e.g. NL123456789B01).")
                : data.error === "invoice_country"
                  ? L("Land: twee letters, bijv. NL of DE.", "Country: two letters, e.g. NL or DE.")
                  : data.error === "invoice_not_possible"
                    ? L("Voor alleen een fooi is er geen factuur.", "There is no invoice for a tip only.")
                    : L("Factuur mailen kan nu niet. Kies “Geen factuur”.", "Emailing the invoice is not available now. Choose “No invoice”."),
            "error",
          );
        if (data?.error === "durable_log_required") return flash(L("Afrekenen staat uit. Meld het de manager.", "Checkout is switched off. Tell the manager."), "error");
        if (data?.error === "not_bookable")
          return flash(
            data.reason === "players_not_bookable"
              ? L("Spelers bijboeken via de app kan nog niet. Doe het bij de balie.", "Adding players in the app is not available yet. Do it at the desk.")
              : data.reason === "players_mixed"
                ? L("Spelers bijboeken reken je apart af: één boeking per keer, zonder andere producten.", "Check out added players on their own: one booking at a time, without other products.")
                : data.reason === "voucher_needs_booked_guest"
                ? L("Ander e-mailadres kan nog niet. Kies de gast uit de lijst.", "Another email address is not available yet. Pick the guest from the list.")
                : data.reason === "walkin_not_configured"
                  ? L("Afrekenen is niet goed ingesteld. Meld het de manager.", "Checkout is not set up correctly. Tell the manager.")
                  : L("Afrekenen kan nog niet voor deze host: alleen het testaccount. Meld het de manager.", "Checkout is not available for this host yet: test account only. Tell the manager."),
            "error",
          );
        if (data?.error === "above_cap") return flash(L(`Bedrag boven de testlimiet (${eur(data.capCents, uiLang)})`, `Amount above the test limit (${eur(data.capCents, uiLang)})`), "error");
        flash(L("Afrekenen lukt niet. Probeer opnieuw.", "Checkout failed. Please try again."), "error");
        return;
      }
      saleRef.current = { id: data.sale.id, clientSaleId };
      setReserving(false);
      pollSale(data.sale.id, round);
    } catch {
      flash(L("Geen verbinding met de server.", "No connection to the server."), "error");
      setStep(null);
      setReserving(false);
      if (!round) setView("cart");
    }
  }

  function pollSale(id: string, round: RoundSale | null = null) {
    let missing = 0;
    const startedAt = Date.now();
    let paidSince: number | null = null;
    let timer: number | undefined;
    const tick = async () => {
      if (saleRef.current?.id !== id) return;
      window.clearTimeout(timer);
      try {
        const res = await fetch(`/api/sales/${id}`, { cache: "no-store" });
        if (res.status === 404) {
          // The server no longer knows this sale: never keep the host waiting on a payment we cannot see.
          if (++missing >= 2) return setStep("unknown");
        } else missing = 0;
        const { sale } = (await res.json()) as { sale?: PublicSale };
        if (!sale) throw new Error("no sale");
        // Cancelled (or a new round started) while this poll was under way: its answer no longer applies.
        if (saleRef.current?.id !== id) return;
        setAttempt(sale.attempt);
        if (sale.status === "booked" && (round || !hasVoucher || sale.vouchers.length)) return finishPaid(sale.vouchers, sale.recipient, sale.id, sale.invoice ?? null, round, sale.roundMail);
        // SumUp says paid while the sale is not booked yet: show that, and offer a check if it lasts.
        if (sale.provider === "successful" || sale.status === "paid") paidSince ??= Date.now();
        const now = Date.now();
        const at = new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
        if (paidSince != null) setPayCheck({ kind: now - paidSince > PAY_CHECK_AFTER_PAID_MS ? "check" : "paid", paidSince, at });
        else if (now - startedAt > PAY_CHECK_AFTER_MS) setPayCheck({ kind: "check", at });
        if (sale.status === "failed") {
          // A cancel (the host's Annuleer, or SumUp reporting the checkout cancelled) is never a decline.
          const out = failedOutcome(sale.lastError, sale.attempt, cancellingRef.current);
          if (out.kind === "cancelled") return backToCartCancelled(round);
          setFailInfo({ declines: out.declines });
          return setStep("fail");
        }
        if (sale.status === "needs_repair") return setStep("repair");
      } catch {
        /* keep polling */
      }
      timer = window.setTimeout(tick, 2000);
    };
    pollNow.current = () => void tick();
    timer = window.setTimeout(tick, 1500);
  }

  function finishPaid(vouchers: PaidVoucher[], to: string | null, saleId?: string, inv?: PublicInvoice | null, round: RoundSale | null = null, roundMail?: "sent" | "failed" | null) {
    if (round) {
      setPaid({ vouchers: [], recipient: to, merch: false, players: false, free: false, saleId, invoice: inv ?? null, round, roundMail });
      return setStep("done");
    }
    setPaid({ vouchers, recipient: to, merch: cart.some((l) => l.kind === "merch" || l.kind === "giveaway"), players: cart.some((l) => l.kind === "players"), free: cart.some((l) => l.kind === "free"), nothingPaid: cartTotal === 0, tipCents: cart.find((l) => l.kind === "tip")?.priceCents ?? 0, saleId, invoice: inv ?? null });
    setStep("done");
  }

  function simulatePaid() {
    if (roundSale) return finishPaid([], recipientLabel(roundSale.recipient).mail, undefined, null, roundSale, "sent");
    const vouchers = cart
      .filter((l) => l.kind === "voucher")
      .flatMap((l) => Array.from({ length: l.qty }, () => ({ code: demoCode(), creditCents: l.creditCents ?? 0, validUntil: null })));
    const to = recipient ? (recipient.type === "guest" ? recipient.guest.maskedEmail : maskEmail(recipient.email)) : null;
    finishPaid(vouchers, to);
  }

  function simulateDeclined() {
    // Auto-retry: the amount goes back on the reader, up to MAX_PAYMENT_ATTEMPTS.
    if (attempt >= MAX_PAYMENT_ATTEMPTS) {
      setFailInfo({ declines: attempt });
      return setStep("fail");
    }
    setAttempt((a) => a + 1);
  }

  async function cancelPayment() {
    const s = saleRef.current;
    let after: PublicSale | null = null;
    if (s && config?.ordersEnabled) {
      cancellingRef.current = true;
      try {
        const res = await fetch(`/api/sales/${s.id}/cancel`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" });
        after = ((await res.json()) as { sale?: PublicSale }).sale ?? null;
      } catch {
        /* the poll shows the final state */
      } finally {
        cancellingRef.current = false;
      }
    }
    // A card tapped just before the cancel: the payment went through. Stay and let the poll finish it.
    if (after && saleRef.current?.id === after.id && (after.status === "paid" || after.status === "booked" || after.status === "needs_repair")) return pollNow.current?.();
    backToCartCancelled(roundSale);
  }

  /** After a cancel: straight back to the cart (a round: its booking screen) with a neutral line (Rik, 2026-12-16). */
  function backToCartCancelled(round: RoundSale | null = null) {
    saleRef.current = null;
    setStep(null);
    setAttempt(1);
    if (round) {
      setRoundUi((u) => u && { ...u, offer: null });
      return flash(L("Niet geboekt. Er is niets afgeschreven en de boeking is vervallen.", "Not booked. Nothing was charged and the booking was dropped."));
    }
    setView("cart");
    flash(L("Betaling afgebroken. Er is niets afgeschreven.", "Payment cancelled. Nothing was charged."));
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
  // Whichever request the gate refused, the same screen, with the address from whichever refusal has it.
  if (config?.gate === "enrol" || catErrorKind === "device") return <EnrolScreen info={mergeGateInfo(config?.gate === "enrol" ? config.gateInfo : null, catGateInfo)} />;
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
  const soloProblemEl = soloProblem && (
    <SoloProblemModal
      kind={soloProblem.kind}
      readerId={reader?.id ?? null}
      onRetry={() => {
        const again = soloProblem.retry;
        setSoloProblem(null);
        again();
      }}
      onClose={() => setSoloProblem(null)}
    />
  );
  const readerModalEl = readerModal && (
    <SoloStatusContext.Provider value={solo}>
    <ReaderModal
      current={reader}
      required={readerModal === "required"}
      hostId={host?.id ?? null}
      onUnpaired={(id) => {
        if (reader?.id !== id) return;
        try {
          localStorage.removeItem(READER_KEY);
        } catch {
          /* nothing stored */
        }
        setReader(null);
      }}
      onClose={() => setReaderModal(null)}
      onChoose={(r) => {
        try {
          localStorage.setItem(READER_KEY, JSON.stringify(r));
        } catch {
          /* stays in memory for this session */
        }
        setReader(r);
        setReaderModal(null);
        if (host) flash(L(`Pinapparaat: ${r.name}`, `Card reader: ${r.name}`));
      }}
    />
    </SoloStatusContext.Provider>
  );
  // First use (Rik, 2026-12-16): a fresh iPad asks where it stands before anyone logs in; never a silent
  // server default. Live only (demo skips it); Instellingen › Locatie changes it later.
  if (!host && locationReady && !chosenLocation && config && config.dataMode !== "demo" && !config.gate)
    return <LocationPicker onChoose={chooseLocation} />;

  if (!host) {
    return (
      <>
        <Login
          hosts={hosts}
          letter={letter}
          setLetter={setLetter}
          onHost={loginAs}
          catalogueInfo={{ fetchedAt, loading, error: catError, source: catalogue?.source ?? null, refresh }}
          location={location}
          dataMode={config?.dataMode ?? null}
          />
        {readerModalEl}
        {soloProblemEl}
        <LiveLoader active={!config} label="Hosts ophalen | Fetching hosts" onRetry={() => window.location.reload()} />
        {/* The last confirmation stays readable after the automatic logout. */}
        <Toast toast={toast} onClose={() => setToast(null)} />
      </>
    );
  }

  let body: React.ReactNode;
  if (!catalogue) body = <div className="center"><div><h1>{L("Catalogus laden…", "Loading catalogue…")}</h1>{catError && <p className="note">{L(`Kon de catalogus niet laden (${catError}).`, `Could not load the catalogue (${catError}).`)}</p>}<button className="ghost" onClick={refresh}>{L("Opnieuw", "Retry")}</button></div></div>;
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
        onPay={() => {
          if (!noPayAfterGuest.current) return startPayment();
          saleRef.current = null;
          setStep("nopay");
        }}
        guestMode={!!config?.cartGuest}
        invoiceDetails={config?.cartGuest && config.invoiceEmail ? { value: invoice, onChange: setInvoice } : null}
      />
    );
  else if (step === "pay")
    body = (
      <PayStep
        reserving={reserving}
        round={roundSale ? roundLabel(roundSale, uiLang) : null}
        total={roundSale ? roundSale.line.priceCents : cartTotal}
        attempt={attempt}
        simulate={!config?.ordersEnabled}
        onPaid={simulatePaid}
        onDeclined={simulateDeclined}
        onCancel={cancelPayment}
        // EUR 1.00 test on this tablet's Solo, refunded automatically (server: /api/test-payment). In
        // simulation the button only confirms that nothing goes to the Solo.
        onTestPayment={config?.testPayment ? startTestPayment : config?.ordersEnabled ? undefined : () => flash(L("Simulatie: er gaat geen € 1 naar de Solo", "Simulation: no €1 is sent to the Solo"))}
        check={config?.ordersEnabled ? payCheck : null}
        onCheck={() => pollNow.current?.()}
        onGiveUp={() => {
          const s = saleRef.current;
          if (s) console.error("pay screen closed while SumUp said paid", { saleId: s.id });
          saleRef.current = null;
          setStuckAt(new Date().toLocaleTimeString("nl-NL", { hour: "2-digit", minute: "2-digit" }));
          setStep("repair");
        }}
      />
    );
  else if (step === "fail")
    body = (
      <FailStep
        info={failInfo}
        round={!!roundSale}
        onRetry={() => startPayment(roundSale)}
        onBack={() => {
          // The sale already ended (failed): nothing to cancel, just back to the cart (a round: another time).
          saleRef.current = null;
          setRoundUi((u) => u && { ...u, offer: null });
          leavePay();
          setAttempt(1);
        }}
      />
    );
  else if (step === "repair") body = <RepairStep onDone={reset} stuck={stuckAt} round={!!roundSale} />;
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
  else if (step === "done") 
    body = (
      <DoneStep
        paid={paid}
        host={host}
        onDone={reset}
        onInvoiceWaiting={setInvoiceWaiting}
        // Products still in the cart: paid separately after the round.
        cart={
          paid?.round && cart.length
            ? {
                text: `${cartCount} × · ${eur(cartTotal, uiLang)}`,
                onOpen: () => {
                  setPaid(null);
                  setRoundUi(null);
                  setRoundSale(null);
                  setStep(null);
                  setView("cart");
                },
              }
            : undefined
        }
      />
    );
  else if (roundUi)
    body = (
      <RoundFlow
        ui={roundUi}
        setUi={setRoundUi}
        guests={guests}
        loadGuests={() => void loadGuests()}
        onBack={() => {
          setRoundUi(null);
          setView("players");
        }}
        onBook={(s) => {
          if (config?.ordersEnabled && !reader) return setReaderModal("required");
          startPayment(s);
        }}
      />
    );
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
          add({ itemId: terms.itemId, priceCents: terms.priceCents, creditCents: terms.creditCents, kind: "voucher", label: terms.label, detail: L(`Tegoed ${eurShort(terms.creditCents)}, voorwaarden akkoord`, `Credit ${eurShort(terms.creditCents)}, terms agreed`) });
        }}
      />
    );
  else if (view === "pickup") body = <PickupView hostId={host?.id ?? ""} flash={flash} />;
  else if (view === "tip")
    body = (
      <TipView
        firstName={host.name.split(" ")[0]}
        current={cart.find((l) => l.kind === "tip")?.priceCents ?? null}
        onAdd={(cents) => {
          // One tip per cart: adding again replaces it (Rik, 2026-12-15).
          const first = host.name.split(" ")[0];
          setCart((c) => [...c.filter((l) => l.kind !== "tip"), { key: "tip", itemId: 0, qty: 1, priceCents: cents, creditCents: null, kind: "tip", label: L("Fooi", "Tip"), detail: L(`Voor ${first}`, `For ${first}`) }]);
          flash(L(`Fooi ${eur(cents, uiLang)} toegevoegd`, `Tip ${eur(cents, uiLang)} added`));
          setView("cart");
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
        onFree={() => setFreeOpen(true)}
        checking={checking}
        goVouchers={() => setView("vouchers")}
        invoice={config?.invoiceEmail && cart.some((l) => l.kind !== "tip") ? { value: invoice, onChange: setInvoice, companyOnly: !!config.cartGuest } : null}
        guestFirst={hasVoucher || (!!config?.cartGuest && cart.some((l) => GUEST_KINDS.has(l.kind)))}
      />
    );
  else if (view === "vouchers") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={chooseVoucher} category="vouchers" onIntroDone={showIntro ? closeIntro : undefined} />;
  else if (view === "test") body = <VouchersView catalogue={catalogue} T={T} lang={lang} setLang={setLang} onPrices={() => setShowPrices(true)} onChoose={(p) => (p.kind === "voucher" ? chooseVoucher(p) : chooseMerch(p))} category="test" />;
  else if (view === "players")
    body = (
      <PlayersView
        hostId={host.id}
        location={location}
        onAdd={(line) => add(line)}
        flash={flash}
        onRound={
          config?.route2
            ? (b) => {
                setRoundSale(null);
                setRoundUi({ recipient: b.maskedEmail ? { type: "guest", guest: b } : null, players: b.players, date: null, offer: null });
              }
            : undefined
        }
        // A completed change ends the host's turn, as every sale does (Rik, 2026-12-11).
        onDone={(m) => {
          flash(m);
          reset();
        }}
      />
    );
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
  const showChat = !step && !roundUi && (terms || view === "vouchers");

  return (
    <UiLangContext.Provider value={uiLang}>
      <LiveLoader active={guestLoading} label={L("Gasten ophalen", "Fetching guests")} onRetry={() => void loadGuests()} onClose={() => setGuestLoading(false)} />
      <LiveLoader active={!catalogue && loading} label={L("Producten ophalen", "Fetching products")} onRetry={() => void refresh()} />
      <div className="app">
        {/* Locked while paying (only Cancel leaves) and after a completed sale (only "Klaar, uitloggen"). */}
        <nav className={`rail ${railLocked(step) ? "locked" : ""}`} aria-disabled={railLocked(step)}>
          {(catalogue?.source === "demo" || config?.dataMode === "demo") && <div className="demotag">DEMO</div>}
          {/* One menu behind the host name (Rik, 2026-12-10): Solo, Help, Refresh, Log out, version. */}
          <div className="who">
            <b className="whoname">{host.name}</b>
            {/* A clear settings entry (Rik, 2026-12-15): the name line alone was not recognised as a menu. */}
            <button className="setbtn" onClick={() => setMenuOpen(true)} aria-haspopup="dialog">
              <GearIcon />
              {L("Instellingen", "Settings")}
              {/* Solo lamp (Rik, 2026-12-30): red or orange, blinking, after two bad readings in a row. */}
              {solo.alarm && <span className={`setlamp ${solo.alarm}`} role="img" aria-label={solo.alarm === "orange" ? L("Solo bijna leeg", "Solo battery low") : L("Solo niet verbonden", "Solo not connected")} />}
            </button>
            {(() => {
              const a = solo.alarm || !reader ? soloAlert(reader ? solo.light : { color: "red", label: "not_connected" }, !!reader, L) : null;
              if (!a) return null;
              // Problem and fix in two lines; one tap to the steps (the Solo modal), or the picker without a Solo.
              return (
                <button className={`soloalert ${solo.alarm ?? "red"}`} onClick={() => setReaderModal(reader ? "show" : "required")}>
                  <b>{a[0]}</b>
                  <span>{a[1]}</span>
                </button>
              );
            })()}
          </div>
          {cats.map((c) => (
            <button
              key={c.id}
              className={`nav ${view === c.id && !step && !terms ? "on" : ""}`}
              onClick={() => {
                setView(c.id);
                setProd(null);
                setStep(null);
                setRoundUi(null);
                setTerms(null);
                setChatOpen(false);
              }}
            >
              <CategoryIcon id={c.id} />
              {c.name}
            </button>
          ))}
          {config?.tips && !host.test && (
            <button
              className={`nav ${view === "tip" && !step && !terms ? "on" : ""}`}
              onClick={() => {
                setView("tip");
                setProd(null);
                setStep(null);
                setRoundUi(null);
                setTerms(null);
                setChatOpen(false);
              }}
            >
              <TipIcon />
              {L("Fooi", "Tip")}
            </button>
          )}
          {config?.pickup && (
            <button
              className={`nav ${view === "pickup" && !step && !terms ? "on" : ""}`}
              onClick={() => {
                setView("pickup");
                setProd(null);
                setStep(null);
                setRoundUi(null);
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
              setRoundUi(null);
              setTerms(null);
            }}
          >
            <span className="payh">
              <EuroIcon />
              Payment
            </span>
            <span className="cartbtn" ref={cartRef} key={bump} data-bump={bump > 0 ? "1" : undefined}>
              <small>
                <CartIcon /> {L("Winkelwagen", "Cart")}
              </small>
              <b>{shown.count ? `${shown.count} × · ${eur(shown.total, uiLang)}` : L("Leeg", "Empty")}</b>
            </span>
          </button>
        </nav>
        <main className="main">
          {config?.invoiceEmail && config.ordersEnabled && step === null && <OpenInvoices hostId={host.id} />}
          {body}
        </main>
      </div>
      {(showChat || chatOpen) && <Chat T={T} open={chatOpen} setOpen={setChatOpen} log={chatLog} setLog={setChatLog} />}
      {helpOpen && <HelpModal lang={uiLang === "en" ? "en" : "nl"} onClose={() => setHelpOpen(false)} />}
      {menuOpen && (
        <SoloStatusContext.Provider value={solo}>
        <AppMenu
          location={location}
          onLocation={(l) => {
            // Another location: another host list (Rik, 2026-12-15). Reloaded by the config effect.
            if (l !== location) chooseLocation(l);
          }}
          readerId={reader?.id ?? null}
          readerName={reader?.name ?? null}
          deviceName={deviceName ? shortDeviceName(deviceName) : null}
          busy={step === "pay" ? "payment" : cart.length ? "cart" : "idle"}
          onClose={() => setMenuOpen(false)}
          lang={uiLang}
          onLang={(l) => {
            setUiLang(l);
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
          onTestPayment={
            config?.testPayment
              ? () => {
                  setMenuOpen(false);
                  if (!reader) return setReaderModal("required");
                  void startTestPayment();
                }
              : undefined
          }
          onHelp={() => {
            // Host help for problems (Rik, 2026-12-15); the guest chat stays on the voucher screen.
            setMenuOpen(false);
            setHelpOpen(true);
          }}
          onLogout={() => {
            setMenuOpen(false);
            if (step === "pay") return window.alert(L("Niet tijdens het betalen", "Not during a payment"));
            if (cart.length) setConfirmOut(true);
            else reset();
          }}
        />
        </SoloStatusContext.Provider>
      )}
      {showPrices && catalogue && <PricesModal catalogue={catalogue} T={T} onClose={() => setShowPrices(false)} />}
      {readerModalEl}
      {soloProblemEl}
      {giveawayAsk && (
        <div className="modal" role="dialog" aria-label={giveawayAsk.product.name}>
          <div className="panel codepanel">
            <Swatch p={giveawayAsk.product} src={giveawayAsk.variant.imageUrl ?? giveawayAsk.product.imageUrl} className="pimg big" />
            <h2 style={{ marginTop: 14 }}>
              <Title name={giveawayAsk.product.name} />
            </h2>
            <div className="choice2">
              <button className="go" onClick={() => addMerch(giveawayAsk.product, giveawayAsk.variant, false)}>
                {L("Verkopen", "Sell")} {eur(giveawayAsk.variant.priceCents, uiLang)}
              </button>
              <button className="ghost" onClick={() => addMerch(giveawayAsk.product, giveawayAsk.variant, true)}>
                {L("Weggeven (gratis)", "Give away (free)")}
              </button>
            </div>
            <button className="linkbtn" onClick={() => setGiveawayAsk(null)}>
              {L("Annuleren", "Cancel")}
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
              label: L(`Vrij bedrag · ${vat}% btw`, `Free amount · ${vat}% VAT`),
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
            <h2>{L("Niet gevonden", "Not found")}</h2>
            <p>{scanError}</p>
            <div className="row">
              <button className="ghost" onClick={() => setScanError(null)}>
                {L("Sluiten", "Close")}
              </button>
              <button
                className="go"
                onClick={() => {
                  setScanError(null);
                  setScanning(true);
                }}
              >
                {L("Opnieuw scannen", "Scan again")}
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
            flash(L(`Gemeld: ${product.name}${v ? ` ${v}` : ""} is op`, `Reported: ${product.name}${v ? ` ${v}` : ""} is sold out`));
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
            <h2>{L("Weet je zeker dat je wilt uitloggen?", "Are you sure you want to log out?")}</h2>
            <p>
              {L(`De bestaande bestelling (${cartCount} × · ${eur(cartTotal)}) gaat verlopen.`, `The current order (${cartCount} × · ${eur(cartTotal, "en")}) will be lost.`)}
            </p>
            <div className="row">
              <button className="ghost" onClick={() => setConfirmOut(false)}>
                {L("Nee, blijven", "No, stay")}
              </button>
              <button className="go" onClick={reset}>
                {L("Ja, uitloggen", "Yes, log out")}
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
      {idleWarn !== null && (
        <div className="modal" role="alertdialog" aria-live="assertive">
          <div className="panel">
            <h2>{L(`Uitloggen over ${idleWarn} s`, `Logging out in ${idleWarn} s`)}</h2>
            <p className="actions">
              <button
                className="go"
                onClick={() => {
                  lastActivity.current = Date.now();
                  setIdleWarn(null);
                }}
              >
                Ik ben er nog | I&apos;m still here
              </button>
            </p>
          </div>
        </div>
      )}
      <Toast toast={toast} onClose={() => setToast(null)} />
    </UiLangContext.Provider>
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
  // A letter is on when any host's first name or surname starts with it (Rik, 2026-12-21).
  const have = new Set(hosts.flatMap((h) => [...loginLetters(h.name)]));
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
        <h2 className="loginhint">First letter of your name | Eerste letter van je naam</h2>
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
  const list = hostsForLetter(hosts, letter);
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

function VouchersView(props: { catalogue: Catalogue; T: TT; lang: Lang; setLang: (l: Lang) => void; onPrices: () => void; onChoose: (p: Product) => void; category: "vouchers" | "test"; onIntroDone?: () => void }) {
  const { catalogue, T, lang } = props;
  const items = catalogue.products.filter((p) => p.category === props.category);
  const test = props.category === "test";
  const [info, setInfo] = useState(false);
  const tools = useRef<HTMLDivElement>(null);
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
          <div ref={tools} style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
            <button className="ghost" style={{ minHeight: 48 }} onClick={props.onPrices}>
              {T.roomPrices}
            </button>
            <LangSwitch lang={lang} setLang={props.setLang} />
          </div>
        )}
      </div>
      {!items.length && <Empty category={props.category} warnings={catalogue.warnings} />}
      {/* Four cards in two columns (Rik, 2026-12-15), each with a coverage line; texts in VOUCHER_CARDS. */}
      <div className={`grid vgrid ${test ? "" : "vgrid2"}`}>
        {items.map((p) => {
          const v = p.variants[0];
          const credit = v.creditCents ?? 0;
          const pct = credit > 0 ? Math.round((1 - v.priceCents / credit) * 100) : 0;
          const card = test ? undefined : VOUCHER_CARDS[credit];
          return (
            <button key={p.id} className={`tile vt ${card ? "vcard4" : ""} ${card?.mostChosen ? "chosen" : ""}`} onClick={() => props.onChoose(p)}>
              {card?.mostChosen && <span className="vpill">{lang === "en" ? "Most chosen" : "Meest gekozen"}</span>}
              {test ? <span className="badge">TEST</span> : pct > 0 && <span className="badge">−{pct}%</span>}
              <span className="sub">{test ? `${p.name} · ${T.credit.toLowerCase()}` : T.credit}</span>
              <span className="amt">{eurShort(credit, lang)}</span>
              <span className="price">
                {T.pay} {eur(v.priceCents, lang)}
              </span>
              {card && <span className="vcov">{card.coverage[lang === "en" ? 1 : 0]}</span>}
            </button>
          );
        })}
      </div>
      {/* Last: its first measure needs the ref on the buttons above, which React sets in tree order. */}
      {props.onIntroDone && <PricesIntro target={tools} lang={lang} onDone={props.onIntroDone} />}
    </>
  );
}

function Empty({ category, warnings }: { category: string; warnings: string[] }) {
  const L = useL();
  const w = warnings.find((x) => x.toLowerCase().includes(`"${category}"`) || x.toLowerCase().includes(category));
  return (
    <div className="panel" style={{ maxWidth: 620, marginBottom: 16 }}>
      <p style={{ margin: 0 }}>{L("Nog geen items in deze categorie.", "No items in this category yet.")}</p>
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
  const L = useL();
  const ul = useUiLang();
  const catName = { vouchers: "Vouchers", players: "Players", clothing: "Clothing", shop: "Shop", specials: "Specials", test: "Test" }[category];
  const product = prod ? catalogue.products.find((p) => p.id === prod) : null;
  if (product) {
    return (
      <>
        <div className="top">
          <div>
            <button className="back" onClick={() => props.setProd(null)}>
              {L(`‹ Terug naar ${catName}`, `‹ Back to ${catName}`)}
            </button>
            <h1 style={{ marginTop: 16 }}>
              <Title name={product.name} />
            </h1>
            <p className="note">{eur(Math.min(...product.variants.map((v) => v.priceCents)), ul)}</p>
          </div>
          <Swatch p={product} className="pimg big" />
        </div>
        <div className="sizes">
          {product.variants.map((v) => {
            const n = availableStock(v);
            return (
              <button key={v.itemId} className={`size ${n <= 0 ? "off" : ""}`} onClick={() => (n <= 0 ? props.onSoldOut(product, v) : props.onChoose(product, v))}>
                {v.size}
                {(n <= 0 || Number.isFinite(n)) && <small className="stock">{n <= 0 ? L("op", "sold out") : n === 1 ? L("1 stuk", "1 left") : L(`${n} stuks`, `${n} left`)}</small>}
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
              {L("Code invoeren", "Enter code")}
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
            ? L("· op", "· sold out")
            : p.sized
              ? L(`· ${have} van ${p.variants.length} ${allSizes(p) ? "maten" : "kleuren"}`, `· ${have} of ${p.variants.length} ${allSizes(p) ? "sizes" : "colours"}`)
              : Number.isFinite(total)
                ? L(`· ${total} op voorraad`, `· ${total} in stock`)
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
                {eur(min, ul)} <span className="sub">{stockLabel}</span>
              </span>
              {!p.sized && <span className="isku">Code {p.variants[0].sku}</span>}
            </button>
          );
        })}
      </div>
    </>
  );
}

function problemText(p: QuoteProblem, L: Pick2 = pick("nl")): string {
  switch (p.reason) {
    case "price_changed":
      return L(`prijs is nu ${eur(p.priceCents)}`, `price is now ${eur(p.priceCents, "en")}`);
    case "out_of_stock":
      return L("is op", "is sold out");
    case "insufficient_stock":
      return L(`nog maar ${p.available} op voorraad`, `only ${p.available} left in stock`);
    case "not_found":
      return L("bestaat niet meer in Quinbook", "no longer exists in Quinbook");
    case "not_allowed":
      return L("alleen voor het testaccount", "test account only");
    case "tip_invalid":
      return L("ongeldig fooibedrag", "invalid tip amount");
    case "invalid_qty":
      return L("ongeldig aantal", "invalid quantity");
    case "tax_unknown":
      return L("btw onbekend, nu niet te verkopen. Meld het de manager", "VAT unknown, cannot be sold now. Tell the manager");
    case "booking_not_found":
      return L("boeking niet meer gevonden", "booking no longer found");
    case "players_over_max":
      return L(`meer dan het maximum${p.max ? ` (${p.max})` : ""} spelers`, `more than the maximum${p.max ? ` (${p.max})` : ""} players`);
    case "players_no_payment":
      return L("geen bijbetaling: bevestig de wijziging in Players, niet via de winkelwagen", "nothing to pay: confirm the change in Players, not in the cart");
    case "players_below_card_minimum":
      return L(
        `${eur(p.priceCents)} is te laag voor de pin: gebruik Vrij bedrag in de winkelwagen of reken bij de balie af`,
        `${eur(p.priceCents, "en")} is too low for the card reader: use Free amount in the cart or pay at the desk`,
      );
    case "players_unavailable":
      return p.message ? L(`prijs niet beschikbaar (${p.message})`, `price not available (${p.message})`) : L("prijs niet beschikbaar", "price not available");
    case "free_invalid":
      return p.field === "count"
        ? L("maximaal één vrij bedrag per verkoop", "at most one free amount per sale")
        : p.field === "note"
          ? L("notitie ontbreekt", "note missing")
          : p.field === "vat"
            ? L("ongeldig btw-tarief", "invalid VAT rate")
            : L("ongeldig bedrag", "invalid amount");
    case "round_unavailable":
      return L("niet meer te boeken", "can no longer be booked");
    case "players_no_price":
      return L("geen prijs voor dit aantal spelers in Quinbook", "no price for this number of players in Quinbook");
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
  /** "Factuur mailen naar..." (null: switched off or nothing to invoice). companyOnly: guest mode. */
  invoice?: { value: InvoiceForm | null; onChange: (v: InvoiceForm | null) => void; companyOnly?: boolean } | null;
  /** The guest is chosen next (vouchers; every product sale with CART_GUEST_REQUIRED). */
  guestFirst?: boolean;
}) {
  const { cart, setCart, problems } = props;
  const L = useL();
  const ul = useUiLang();
  if (!cart.length)
    return (
      <>
        <div className="top">
          <h1>{L("Winkelwagen", "Cart")}</h1>
          <button className="ghost" onClick={props.onFree}>
            {L("Vrij bedrag", "Free amount")}
          </button>
        </div>
        <div className="panel">
          <p>{L("Nog niets gekozen.", "Nothing chosen yet.")}</p>
          <button className="ghost" onClick={props.goVouchers}>
            {L("Naar vouchers", "Go to vouchers")}
          </button>
        </div>
      </>
    );
  const label = (key: string) => cart.find((l) => l.key === key)?.label ?? key;
  return (
    <>
      <div className="top">
        <h1>{L("Winkelwagen", "Cart")}</h1>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <button className="ghost" onClick={props.onFree}>
            {L("Vrij bedrag", "Free amount")}
          </button>
          <button className="rm" onClick={() => setCart([])}>
            {L("Alles leegmaken", "Clear all")}
          </button>
        </div>
      </div>
      {problems && (
        <div className="panel warn" role="alert" style={{ marginBottom: 16 }}>
          <b>{L("Even checken: Quinbook zegt iets anders", "Check: Quinbook says something else")}</b>
          <ul>
            {problems.problems.map((p, i) => (
              <li key={i}>
                {label(p.key)}: {problemText(p, L)}
              </li>
            ))}
            {problems.errors.includes("below_card_minimum") && <li>{L("Totaal is onder € 1,00: SumUp weigert dat.", "Total is below €1.00: SumUp declines that.")}</li>}
          </ul>
          <button className="go" onClick={() => props.onApply(problems)}>
            {L("Winkelwagen bijwerken", "Update cart")}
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
            {l.kind === "players" || l.kind === "free" || l.kind === "tip" ? (
              <span />
            ) : (
            <div className="qty">
              <button className="qb" aria-label={L("Minder", "Less")} onClick={() => setCart(l.qty <= 1 ? cart.filter((_, j) => j !== i) : cart.map((x, j) => (j === i ? { ...x, qty: x.qty - 1 } : x)))}>
                −
              </button>
              <b>{l.qty}</b>
              <button className="qb" aria-label={L("Meer", "More")} onClick={() => setCart(cart.map((x, j) => (j === i ? { ...x, qty: x.qty + 1 } : x)))}>
                +
              </button>
            </div>
            )}
            <b className="lp">{l.kind === "giveaway" ? L("Gratis", "Free") : eur(l.qty * l.priceCents, ul)}</b>
            <button className="rm" onClick={() => setCart(cart.filter((_, j) => j !== i))}>
              {L("Verwijder", "Remove")}
            </button>
          </div>
        ))}
        {props.invoice && !props.invoice.companyOnly && <InvoiceFields value={props.invoice.value} onChange={props.invoice.onChange} />}
        {/* Guest mode, Players (the booker is known): only company details; product sales get them on the guest screen. */}
        {props.invoice?.companyOnly && !props.guestFirst && cart.some((l) => l.kind === "players") &&
          (props.invoice.value ? (
            <CompanyFields value={props.invoice.value} onChange={props.invoice.onChange} to={L("de boeker", "the booker")} />
          ) : (
            <button className="ghost invoiceopen" onClick={() => props.invoice!.onChange(emptyInvoice())}>
              {L("Afrekenen + factuurgegevens", "Checkout + invoice details")}
            </button>
          ))}
        <div className="tot">
          <div>
            <span className="note">{L("Totaal", "Total")}</span>
            <div className="amt">{eur(props.total, ul)}</div>
          </div>
          <button className="go" onClick={props.onCheckout} disabled={props.checking}>
            {props.checking ? L("Controleren…", "Checking…") : props.guestFirst ? L("Gast kiezen", "Choose guest") : L("Afrekenen", "Checkout")}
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
  /** CART_GUEST_REQUIRED: every product sale, not only vouchers. */
  guestMode?: boolean;
  /** Guest mode with invoices on: "Afrekenen + factuurgegevens" (company fields; email = the guest's). */
  invoiceDetails?: { value: InvoiceForm | null; onChange: (v: InvoiceForm | null) => void } | null;
}) {
  const { stage, mode, room, guests, recipient } = props;
  const forVoucher = props.cart.some((l) => l.kind === "voucher");
  const L = useL();
  const [otherName, setOtherName] = useState(props.recipient?.type === "email" ? props.recipient.name : "");
  const ul = useUiLang();
  const MODES = {
    done: [L("Net klaar", "Just finished"), L("Speler die net uit een kamer komt", "Player who just came out of a room")],
    now: [L("Speelt nu", "Playing now"), L("Groep die nu in een kamer zit", "Group in a room right now")],
    next: [L("Begint straks", "Starting soon"), L("Speler die zo gaat spelen", "Player about to play")],
    other: [L("Ander e-mailadres", "Other email address"), L("Nieuw adres invoeren", "Enter a new address")],
  } as const;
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
  // No bookings today (list loaded and empty): only "Ander e-mailadres" (Rik, 2026-12-16).
  const noBookings = guests !== null && guests.length === 0;
  if (stage === "mode")
    body = (
      <>
      {noBookings && <p className="note">{L("Vandaag geen boekingen in de lijst. Vul de gegevens van de gast in.", "No bookings in today's list. Enter the guest's details.")}</p>}
      <div className="choices four">
        {(Object.keys(MODES) as (keyof typeof MODES)[]).filter((k) => !noBookings || k === "other").map((k) => (
          <button key={k} className="tile choice" onClick={() => pickMode(k)}>
            <b>{MODES[k][0]}</b>
            <span className="sub">{MODES[k][1]}</span>
          </button>
        ))}
      </div>
      </>
    );
  if (stage === "room")
    body = (
      <>
        <p className="note">{L("Uit welke kamer?", "Which room?")}</p>
        {guests === null && <p className="note">{L("Gasten laden…", "Loading guests…")}</p>}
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
                <span className="sub">{x ? `${mode === "next" ? L("Begint", "Starts") : L("Gestart", "Started")} ${hm(x.start)}` : L("Geen boeking", "No booking")}</span>
              </button>
            );
          })}
        </div>
        {guests !== null && !guests.length && (
          <p className="note">
            {L("Geen gastenlijst beschikbaar. Kies", "No guest list available. Choose")}{" "}
            <button className="linkbtn" onClick={() => pickMode("other")}>
              {L("ander e-mailadres", "another email address")}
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
        <p className="note">{L("Is dit de gast?", "Is this the guest?")}</p>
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
              {g.players ? L(` · ${g.players} sp.`, ` · ${g.players} pl.`) : ""}
              <br />
              <span className="e">{g.maskedEmail}</span>
            </span>
            <span className="tag">{L("Kies", "Choose")}</span>
          </button>
        ))}
        <p className="note">
          {L("Niet de goede persoon? Kies", "Not the right person? Choose")}{" "}
          <button className="linkbtn" onClick={() => pickMode("other")}>
            {L("ander e-mailadres", "another email address")}
          </button>
          .
        </p>
      </>
    );
  }
  if (stage === "other") {
    // R3 (Rik, 2026-12-15): the voucher goes to this address; Quinbook needs a name for a new customer.
    const name = otherName.trim().replace(/\s+/g, " ");
    const valid = EMAIL_RE.test(props.custom) && name.length >= 2 && name.length <= 80;
    body = (
      <div className="panel" style={{ maxWidth: 560 }}>
        <label htmlFor="othername" className="note">
          {L("Naam van de gast", "Guest name")}
        </label>
        <input type="text" id="othername" autoComplete="off" autoCapitalize="words" value={otherName} placeholder={L("Voornaam Achternaam", "First Last")} maxLength={80} onChange={(e) => setOtherName(e.target.value)} />
        <label htmlFor="custom" className="note" style={{ display: "block", marginTop: 14 }}>
          {L("E-mailadres van de gast", "Guest email address")}
        </label>
        <input
          type="email"
          id="custom"
          autoComplete="off"
          inputMode="email"
          value={props.custom}
          placeholder={L("naam@voorbeeld.nl", "name@example.com")}
          onChange={(e) => props.setCustom(e.target.value.trim())}
        />
        <div className="tot">
          <span />
          <button
            className="go"
            disabled={!valid}
            onClick={() => {
              props.setRecipient({ type: "email", email: props.custom, name });
              props.setStage("confirm");
            }}
          >
            {L("Verder", "Next")}
          </button>
        </div>
      </div>
    );
  }
  if (stage === "confirm" && recipient) {
    body = (
      <div className="panel" style={{ maxWidth: 620 }}>
        <span className="note">{forVoucher ? L("Voucher gaat naar", "Voucher goes to") : L("Op naam van", "In the name of")}</span>
        <h2 style={{ margin: "6px 0" }}>{recipient.type === "guest" ? recipient.guest.shortName : recipient.name || L("Nieuw adres", "New address")}</h2>
        <p className="e" style={{ margin: "0 0 14px" }}>
          {recipient.type === "guest" ? recipient.guest.maskedEmail : maskEmail(recipient.email)}
        </p>
        {props.cart.map((l) => (
          <div key={l.key} className="line two-col">
            <span>
              {l.qty} × {l.label}
            </span>
            <b>{eur(l.qty * l.priceCents, ul)}</b>
          </div>
        ))}
        {props.invoiceDetails?.value && <CompanyFields value={props.invoiceDetails.value} onChange={props.invoiceDetails.onChange} to={recipient.type === "guest" ? recipient.guest.maskedEmail : maskEmail(recipient.email)} />}
        <div className="tot">
          <div>
            <span className="note">{L("Te betalen", "To pay")}</span>
            <div className="amt">{eur(props.total, ul)}</div>
          </div>
          <span className="paybtns">
            {props.invoiceDetails && !props.invoiceDetails.value && (
              <button className="ghost" onClick={() => props.invoiceDetails!.onChange(emptyInvoice())}>
                {L("Afrekenen + factuurgegevens", "Checkout + invoice details")}
              </button>
            )}
            <button className="go" onClick={props.onPay}>
              {L("Afrekenen", "Checkout")}
            </button>
          </span>
        </div>
        {props.guestMode && props.invoiceDetails && !props.invoiceDetails.value && <p className="note">{L("De factuur gaat naar het e-mailadres van de gast.", "The invoice goes to the guest's email address.")}</p>}
      </div>
    );
  }
  return (
    <>
      <div className="top">
        <div>
          <button className="back" onClick={back}>
            {L("‹ Terug", "‹ Back")}
          </button>
          <h1 style={{ marginTop: 16 }}>{stage === "confirm" ? L("Klopt dit?", "Is this correct?") : forVoucher ? L("Wie krijgt de voucher?", "Who gets the voucher?") : L("Wie is de gast?", "Who is the guest?")}</h1>
          {crumbs && <p className="note">{crumbs}</p>}
        </div>
      </div>
      {body}
    </>
  );
}

/** The Solo refused the amount: plain words, a retry, and for an open payment a way to stop it. */
function SoloProblemModal(props: { kind: "reader_offline" | "reader_busy"; readerId: string | null; onRetry: () => void; onClose: () => void }) {
  const L = useL();
  const [stopping, setStopping] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  async function stopOpenPayment() {
    setStopping(true);
    const res = await fetch("/api/readers/terminate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ readerId: props.readerId }) }).catch(() => null);
    setStopping(false);
    setNote(
      res?.ok
        ? L("Betaling op de Solo geannuleerd. Tik Opnieuw.", "Payment on the Solo cancelled. Tap Try again.")
        : L("Annuleren lukte niet. Druk op de Solo zelf op X en tik Opnieuw.", "Could not cancel. Press X on the Solo itself and tap Try again."),
    );
  }
  return (
    <div className="modal" role="dialog" aria-label="Solo">
      <div className="panel codepanel">
        <h2>
          {props.kind === "reader_offline"
            ? L("De Solo is niet verbonden. Loop de stappen na en tik Opnieuw.", "The Solo is not connected. Go through the steps and tap Try again.")
            : L("Er staat nog een betaling open op de Solo.", "A payment is still open on the Solo.")}
        </h2>
        {props.kind === "reader_offline" && <SoloSteps problem="not_connected" L={L} />}
        {note && <p className="note">{note}</p>}
        <div className="choice2">
          {props.kind === "reader_busy" && !note && (
            <button className="ghost" disabled={stopping} onClick={() => void stopOpenPayment()}>
              {L("Annuleer die betaling", "Cancel that payment")}
            </button>
          )}
          <button className="go" onClick={props.onRetry}>
            {L("Opnieuw", "Try again")}
          </button>
        </div>
        <button className="ghost" onClick={props.onClose}>
          {L("Sluiten", "Close")}
        </button>
      </div>
    </div>
  );
}

function PayStep(props: {
  /** "Nog een ronde": what is being paid. */
  round?: string | null;
  /** The slot is still being booked in Quinbook: nothing on the Solo yet. */
  reserving?: boolean;
  total: number;
  attempt: number;
  simulate: boolean;
  onPaid: () => void;
  onDeclined: () => void;
  onCancel: () => void;
  /** EUR 1.00 test on the Solo. Only offered where the server allows it (simulation: simulated). */
  onTestPayment?: () => void;
  /** What SumUp said (live only): "paid" -> processing text, "check" -> Controleer betaling. */
  check?: null | { kind: "paid" | "check"; paidSince?: number; at?: string };
  onCheck?: () => void;
  /** Paid at SumUp but not finished by the app: leave as "paid, needs a manager" (RepairStep). */
  onGiveUp?: () => void;
}) {
  const retry = props.attempt > 1;
  const sumupPaid = props.check?.paidSince != null;
  const L = useL();
  const ul = useUiLang();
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
          <div className="payamount">{eur(props.total, ul)}</div>
          {props.round && <p className="note rd-paying">{props.round}</p>}
          {retry && (
            <div className="retry">
              {L(`Geweigerd. Poging ${props.attempt} van ${MAX_PAYMENT_ATTEMPTS}`, `Declined. Attempt ${props.attempt} of ${MAX_PAYMENT_ATTEMPTS}`)}
            </div>
          )}
          <h1>
            {props.reserving
              ? L("Tijd vastleggen…", "Reserving the time…")
              : sumupPaid
              ? L("Betaald. Even verwerken…", "Paid. Processing…")
              : retry
                ? L("Probeer het nog een keer", "Try once more")
                : L("Laat de gast pinnen", "Let the guest pay by card")}
          </h1>
          {retry && !sumupPaid && <p className="note">{L("Pas in de chipsleuf en pincode, of een andere pas.", "Card in the chip slot with PIN, or another card.")}</p>}
          {/* The whole pay step (Rik, 2026-12-16): SumUp reports a tapped card only after a few seconds. */}
          {props.check?.kind !== "check" && (
            <p className="paywait" role="status">
              <span className="spin" aria-hidden="true" />
              {props.reserving ? L("Daarna komt het bedrag op de Solo.", "Then the amount appears on the Solo.") : sumupPaid ? L("Betaling ontvangen, de app rondt hem af.", "Payment received, the app is finishing it.") : L("We wachten op de SumUp-lezer. Dat kan even duren.", "Waiting for the SumUp reader. This can take a moment.")}
            </p>
          )}
          {props.check?.kind === "check" && (
            <div className="paycheck">
              <p className="note">
                {sumupPaid
                  ? L("SumUp meldt de betaling als gelukt, maar de app rondt hem nog niet af. Niet opnieuw laten pinnen.", "SumUp reports the payment as successful, but the app has not finished it yet. Do not let the guest pay again.")
                  : L("Nog geen uitslag van de Solo. Kijk wat de Solo laat zien.", "No result from the Solo yet. Check what the Solo shows.")}
              </p>
              <button className="go" onClick={props.onCheck}>
                {L("Controleer betaling", "Check payment")}
              </button>
              {props.check.at && <p className="note">{L(`Laatst gecontroleerd ${props.check.at}`, `Last checked ${props.check.at}`)}</p>}
            </div>
          )}
          <p className="actions">
            {props.simulate && (
              <>
                <button className="go" onClick={props.onPaid}>
                  {L("Simuleer: betaald", "Simulate: paid")}
                </button>
                <button className="ghost" onClick={props.onDeclined}>
                  {L("Simuleer: geweigerd", "Simulate: declined")}
                </button>
              </>
            )}
            {/* Once SumUp says paid there is nothing to cancel or test any more. */}
            {props.onTestPayment && !sumupPaid && !props.round && (
              <button className="ghost" onClick={props.onTestPayment}>
                {L("Testbetaling € 1", "Test payment €1")}
              </button>
            )}
            {!sumupPaid && !props.reserving && (
              <button className="ghost" onClick={props.onCancel}>
                {L("Annuleer", "Cancel")}
              </button>
            )}
            {sumupPaid && props.check?.kind === "check" && props.onGiveUp && (
              <button className="ghost" onClick={props.onGiveUp}>
                {L("Afsluiten: manager regelt de rest", "Close: a manager handles the rest")}
              </button>
            )}
          </p>
          {props.simulate && <p className="note">{L("Simulatie: betalen staat uit.", "Simulation: payments are off.")}</p>}
        </div>
      </div>
    </div>
  );
}

/** Payment not completed (Rik, 2026-12-16): true in every case; another card only after real declines. */
function FailStep({ info, round, onRetry, onBack }: { info: FailInfo; round?: boolean; onRetry: () => void; onBack: () => void }) {
  const L = useL();
  const declines = info.declines;
  return (
    <div className="center">
      <div>
        <h1 className="bad">{L("Betaling niet gelukt", "Payment not completed")}</h1>
        <p className="note">{round ? L("Niet geboekt. Er is niets afgeschreven en de boeking is vervallen.", "Not booked. Nothing was charged and the booking was dropped.") : L("Er is niets afgeschreven en niets geboekt. De winkelwagen staat er nog.", "Nothing was charged and nothing booked. The cart is still there.")}</p>
        {declines > 0 && (
          <p className="note">
            {declines === 1
              ? L("Kaart geweigerd: vraag om een andere pas of telefoon.", "Card declined: ask for another card or phone.")
              : L(`Kaart ${declines} keer geweigerd: vraag om een andere pas of telefoon.`, `Card declined ${declines} times: ask for another card or phone.`)}
          </p>
        )}
        <p className="actions">
          <button className="go" onClick={onRetry}>
            {round ? L("Opnieuw proberen", "Try again") : L("Nieuwe ronde starten", "Start a new round")}
          </button>
          <button className="ghost" onClick={onBack}>
            {round ? L("Andere tijd kiezen", "Choose another time") : L("Terug naar winkelwagen", "Back to cart")}
          </button>
        </p>
      </div>
    </div>
  );
}

function UnknownStep({ onDone }: { onDone: () => void }) {
  const L = useL();
  return (
    <div className="center">
      <div>
        <h1 className="bad">{L("Status onbekend", "Status unknown")}</h1>
        <p className="note">{L("Kijk in SumUp of er betaald is. Niet opnieuw laten betalen. Meld het de manager.", "Check in SumUp whether it was paid. Do not let the guest pay again. Tell the manager.")}</p>
        <p className="actions">
          <button className="go" onClick={onDone}>
            {L("Begrepen, uitloggen", "Understood, log out")}
          </button>
        </p>
      </div>
    </div>
  );
}

function RepairStep({ onDone, stuck, round }: { onDone: () => void; stuck?: string | null; round?: boolean }) {
  const L = useL();
  return (
    <div className="center">
      <div>
        <h1 className="bad">{round ? L("Betaald, boeking nakijken", "Paid, check the booking") : L("Betaald, maar niet geboekt", "Paid, but not booked")}</h1>
        {stuck ? (
          <>
            {/* Host closed the pay screen after SumUp said paid: the app could not finish the sale. */}
            <p className="note">{L("SumUp meldt de betaling als gelukt, maar de app kon de verkoop niet afronden. Niet opnieuw laten betalen.", "SumUp reports the payment as successful, but the app could not finish the sale. Do not let the guest pay again.")}</p>
            <p className="note">{L(`Meld het de manager, met de tijd: ${stuck}.`, `Tell the manager, with the time: ${stuck}.`)}</p>
          </>
        ) : (
          <>
            <p className="note">{round ? L("De gast heeft betaald en de tijd is geboekt, maar de betaling staat nog niet in Quinbook. Niet opnieuw laten betalen.", "The guest paid and the time is booked, but the payment is not in Quinbook yet. Do not let the guest pay again.") : L("De gast heeft betaald, maar Quinbook nam de bestelling niet aan. Niet opnieuw laten betalen.", "The guest paid, but Quinbook did not accept the order. Do not let the guest pay again.")}</p>
            <p className="note">{L("De verkoop staat gemarkeerd voor de manager, die hem handmatig afmaakt.", "The sale is flagged for the manager, who will finish it by hand.")}</p>
          </>
        )}
        <p className="actions">
          <button className="go" onClick={onDone}>
            {L("Begrepen, uitloggen", "Understood, log out")}
          </button>
        </p>
      </div>
    </div>
  );
}

// This tablet's reader: chosen once from the paired Solos, changed only on purpose.
// Always bilingual (English | Dutch): the picker is also seen before anyone has chosen a language.
function ReaderModal({
  current,
  required,
  hostId,
  onUnpaired,
  onClose,
  onChoose,
}: {
  current: ChosenReader | null;
  required: boolean;
  /** Logged with pair/unpair (who did it). */
  hostId: string | null;
  onUnpaired: (id: string) => void;
  onClose: () => void;
  onChoose: (r: ChosenReader) => void;
}) {
  const L = useL();
  const [picking, setPicking] = useState(!current);
  const [readers, setReaders] = useState<PairedReader[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ reader: PairedReader; usedBy: string } | null>(null);
  // Solo management (Rik, 2026-12-15): pair a new Solo step by step, unpair one.
  const [wizard, setWizard] = useState(false);
  const [unpairAsk, setUnpairAsk] = useState<PairedReader | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [listKey, setListKey] = useState(0);
  useEffect(() => {
    if (!picking) return;
    setReaders(null);
    fetch("/api/readers", { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        setReaders(((await r.json()) as { readers: PairedReader[] }).readers);
      })
      .catch(() => setError("The card readers could not be loaded. | Pinapparaten konden niet geladen worden."));
  }, [picking, listKey]);
  // The open Solo list re-reads itself every 10 s, so a Solo that wakes up shows its new reading by itself.
  const loaded = readers !== null;
  const listOpen = picking && !wizard && !unpairAsk && !confirm;
  useEffect(() => {
    if (!listOpen || !loaded) return;
    let stop = false;
    const t = setInterval(() => {
      if (document.visibilityState === "hidden") return;
      fetch("/api/readers", { cache: "no-store" })
        .then(async (res) => {
          if (!res.ok) return;
          const next = ((await res.json()) as { readers: PairedReader[] }).readers;
          if (!stop) setReaders(next);
        })
        .catch(() => {});
    }, SOLO_LIST_POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [listOpen, loaded, listKey]);

  async function doUnpair(r: PairedReader) {
    setError(null);
    const res = await fetch(`/api/readers/${encodeURIComponent(r.id)}`, { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostId }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setUnpairAsk(null);
    if (!res?.ok)
      return setError(
        data.error === "checkout_open"
          ? L("Er loopt een betaling op deze Solo. Eerst afronden of annuleren.", "A payment is running on this Solo. Finish or cancel it first.")
          : L("Ontkoppelen lukt niet. Probeer opnieuw.", "Could not unpair. Try again."),
      );
    onUnpaired(r.id);
    setNotice(L(`${r.name} ontkoppeld. Op de Solo: Connections › API › Disconnect.`, `${r.name} unpaired. On the Solo: Connections › API › Disconnect.`));
    setListKey((k) => k + 1);
  }

  if (wizard)
    return (
      <PairWizard
        hostId={hostId}
        onUse={(r) => {
          setWizard(false);
          void choose({ id: r.id, name: r.name, status: "paired", model: "solo" });
        }}
        onDone={() => {
          setWizard(false);
          setListKey((k) => k + 1);
        }}
      />
    );
  if (unpairAsk)
    return (
      <div className="modal" role="dialog" aria-label="Solo">
        <div className="panel codepanel readerpanel">
          <h2>{L(`${unpairAsk.name} ontkoppelen?`, `Unpair ${unpairAsk.name}?`)}</h2>
          <p>{L("Betalen op deze Solo stopt direct.", "Payments on this Solo stop right away.")}</p>
          <div className="row">
            <button className="ghost" onClick={() => setUnpairAsk(null)}>
              {L("Terug", "Back")}
            </button>
            <button className="go danger" onClick={() => void doUnpair(unpairAsk)}>
              {L("Ontkoppelen", "Unpair")}
            </button>
          </div>
        </div>
      </div>
    );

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
          <CurrentSolo current={current} onClose={onClose} onPick={() => setPicking(true)} />
        ) : (
          <>
            {required && <p>Pick the SumUp Solo at this desk. | Kies de SumUp Solo bij deze balie.</p>}
            {error && <p className="bad">{error}</p>}
            {!error && readers === null && <p>Loading… | Laden…</p>}
            {notice && <p className="note">{notice}</p>}
            {readers && !readers.length && <p className="bad">No paired card reader found. | Geen gekoppeld pinapparaat gevonden.</p>}
            <div className={`readercards ${readers?.length === 1 ? "one" : ""}`}>
              {readers?.map((r) => {
                const online = r.live ? r.live.online : null;
                const battery = r.live?.batteryLevel ?? null;
                const measured = battery != null ? readingTime(r.live?.lastActivity) : null;
                return (
                  <button key={r.id} className={`readerpick ${current?.id === r.id ? "on" : ""}`} onClick={() => choose(r)}>
                    <SoloArt online={online} />
                    <b>{r.name}</b>
                    <small>
                      {online !== null && <span className={`dot ${online ? "ok" : "off"}`} />}
                      {online === null ? "" : online ? "Online" : "Offline"}
                      {battery != null ? ` · ${battery}%` : ""}
                    </small>
                    {measured && <small>{L(`Gemeten: ${measured}`, `Measured: ${measured}`)}</small>}
                    {/* An old low reading may be out of date (Rik, 2026-12-30: 2% shown, 100% real): check, do not claim. */}
                    {isLowBattery(battery) && <small className="warnline">{isRecent(r.live?.lastActivity) ? "Charge it | Opladen" : "Check the Solo | Kijk op de Solo"}</small>}
                    {r.usedBy && (
                      <small>
                        In use by | In gebruik door {r.usedBy}
                      </small>
                    )}
                    {current?.id === r.id && <small>{L("Op deze iPad", "On this iPad")}</small>}
                    <span
                      role="button"
                      tabIndex={0}
                      className="linkbtn unpair"
                      onClick={(e) => {
                        e.stopPropagation();
                        setNotice(null);
                        setUnpairAsk(r);
                      }}
                    >
                      {L("Ontkoppelen", "Unpair")}
                    </span>
                  </button>
                );
              })}
            </div>
            <div className="row">
              <button className="ghost" onClick={onClose}>
                {L("Sluiten", "Close")}
              </button>
              <button
                className="ghost"
                onClick={() => {
                  setNotice(null);
                  setWizard(true);
                }}
              >
                {L("Nieuwe Solo koppelen", "Pair a new Solo")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * This iPad's Solo in the card reader modal (Rik, 2026-12-30): the live light and words of the menu row
 * (same hook), battery %, and when not green the help steps plus Check again. Re-checks by itself every
 * few seconds while open and not green.
 */
function CurrentSolo({ current, onClose, onPick }: { current: ChosenReader; onClose: () => void; onPick: () => void }) {
  const L = useL();
  const { light, live, loading, check, setModalOpen } = useSoloStatus();
  useEffect(() => {
    setModalOpen(true);
    void check();
    return () => setModalOpen(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const battery = live?.batteryLevel ?? null;
  const measured = battery != null && light?.label !== "unpaired" && light?.label !== "ipad_offline" ? readingTime(live?.lastActivity) : null;
  // A recent level stands next to the status; an old one only in the line with its time.
  const levelInStatus = battery != null && isRecent(live?.lastActivity) && (light?.color === "green" || light?.color === "orange");
  const problem = light && light.color !== "green" ? light.label : null;
  return (
    <>
      <div className="readercards one">
        <div className={`readerpick on ${light ? `state-${light.color}` : ""}`}>
          <span className="soloicon big" aria-hidden="true">
            <SoloArt online={light?.color === "red" ? false : null} />
            <span className={`dot ${light?.color ?? "grey"}`} />
          </span>
          <b>{current.name}</b>
          <span className="solonow" role="status">
            {soloLabel(light, L)}
            {levelInStatus ? ` · ${battery}%` : ""}
          </span>
          {measured && (
            <small>
              {levelInStatus
                ? L(`Gemeten: ${measured}`, `Measured: ${measured}`)
                : L(`Laatste meting: ${battery}% om ${measured}`, `Last reading: ${battery}% at ${measured}`)}
            </small>
          )}
          {/* An old low reading may be out of date (Alchemist, 2026-12-30): check, do not claim, no alarm. */}
          {measured && isSilent(live?.lastActivity) && isLowBattery(battery) && <small className="warnline">{L("Kijk op de Solo", "Check the Solo")}</small>}
        </div>
      </div>
      {problem && <SoloSteps problem={problem} live={live} L={L} />}
      <div className="row">
        <button className="ghost" onClick={onClose}>
          {L("Sluiten", "Close")}
        </button>
        {problem && problem !== "unpaired" && (
          <button className="go" disabled={loading} onClick={() => void check()}>
            {L("Opnieuw controleren", "Check again")}
          </button>
        )}
        <button className={problem === "unpaired" ? "go" : "ghost"} onClick={onPick}>
          {problem === "unpaired" ? L("Kies of koppel een Solo", "Choose or pair a Solo") : L("Wijzigen", "Change")}
        </button>
      </div>
    </>
  );
}

// First start on a new iPad (device gate): one field for this iPad's code. Short, bilingual.
function EnrolScreen({ info }: { info?: GateInfo | null }) {
  // Code field only when the server explicitly offers the code route (adminRoute true); see lib/gate-refusal.
  const v = enrolView(info);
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
      <h1>{v.title}</h1>
      {v.lines.map((l) => (
        <p key={l} className="note">
          {l}
        </p>
      ))}
      {v.showIp && (
        // Large enough to read off an iPad and copy into OS Beurs Settings (Rik, 2026-12-20).
        <p className="gateip">
          <span>This address | Dit adres</span>
          <b>{info?.ip ?? "?"}</b>
        </p>
      )}
      {v.showCode && (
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
      {v.retry && (
        <button className="ghost" onClick={() => window.location.reload()}>
          Opnieuw proberen | Try again
        </button>
      )}
      {/* Same hard refresh as the menu (Rik, 2026-12-11): works here without a host and without any API call. */}
      {v.retry && (
        <p className="note">
          <button className="linkbtn" aria-label="Vernieuwen en cache legen | Refresh and clear cache" onClick={() => void hardRefresh()}>
            Refresh
          </button>
        </p>
      )}
      {msg && <p className="bad">{msg}</p>}
    </div>
  );
}

// Giveaway only (EUR 0.00): nothing on the card reader; the host confirms.
function NoPaymentStep({ onConfirm, onBack }: { onConfirm: () => void; onBack: () => void }) {
  const [busy, setBusy] = useState(false);
  const L = useL();
  const ul = useUiLang();
  return (
    <div className="center">
      <div>
        <h1>{L("Niets te betalen", "Nothing to pay")}</h1>
        <div className="amt" style={{ margin: "18px 0" }}>
          {eur(0, ul)}
        </div>
        <p className="actions">
          <button className="ghost" onClick={onBack} disabled={busy}>
            {L("Terug", "Back")}
          </button>
          <button
            className="go"
            disabled={busy}
            onClick={() => {
              setBusy(true);
              onConfirm();
            }}
          >
            {L("Bevestigen", "Confirm")}
          </button>
        </p>
      </div>
    </div>
  );
}

/** Never wait longer than this for the invoice, whatever the polls say (the server gives up after ~65 s). */
const INVOICE_WAIT_MAX_MS = 90_000;

function DoneStep({ paid, host, onDone, onInvoiceWaiting, cart }: { paid: Paid | null; host: Host; onDone: () => void; onInvoiceWaiting?: (w: boolean) => void; cart?: { text: string; onOpen: () => void } }) {
  const vouchers = paid?.vouchers ?? [];
  const L = useL();
  // Rik, 2026-12-16: with an invoice, "Klaar, uitloggen" waits until it is sent, failed or timed out.
  const [waiting, setWaiting] = useState(paid?.invoice?.status === "pending");
  useEffect(() => {
    if (!waiting) return;
    const t = window.setTimeout(() => setWaiting(false), INVOICE_WAIT_MAX_MS);
    return () => window.clearTimeout(t);
  }, [waiting]);
  useEffect(() => {
    onInvoiceWaiting?.(waiting);
  }, [waiting, onInvoiceWaiting]);
  useEffect(() => () => onInvoiceWaiting?.(false), [onInvoiceWaiting]);
  const ul = useUiLang();
  return (
    <div className="center">
      <div>
        <div className="okmark">
          <CheckIcon size={52} />
        </div>
        <h1>{paid?.round ? L("Geboekt", "Booked") : paid?.nothingPaid ? L("Klaar", "Done") : L("Betaald", "Paid")}</h1>
        {paid?.round && (
          <>
            <p className="rd-booked">{roundLabel(paid.round, ul)}</p>
            {paid.roundMail === "failed" ? (
              <p className="note bad">{L("De bevestigingsmail is niet verstuurd. De boeking staat wel vast. Meld het de manager.", "The confirmation email was not sent. The booking is confirmed. Tell the manager.")}</p>
            ) : (
              paid.recipient && <p className="note">{L(`Bevestiging naar ${paid.recipient}`, `Confirmation to ${paid.recipient}`)}</p>
            )}
          </>
        )}
        {vouchers.length ? (
          <>
            <p className="note">{L(`Vouchercode${vouchers.length > 1 ? "s" : ""}, voor als de gast hem op een kaartje wil:`, `Voucher code${vouchers.length > 1 ? "s" : ""}, in case the guest wants it on a card:`)}</p>
            <div className="codes">
              {vouchers.map((v) => (
                <div className="vcard" key={v.code}>
                  <span className="code">{v.code}</span>
                  <div className="vmeta">
                    <span>
                      <small>{L("Waarde", "Value")}</small>
                      <b>{eurShort(v.creditCents)}</b>
                    </span>
                    <span>
                      <small>{L("Geldig t/m", "Valid until")}</small>
                      <b>{v.validUntil ? new Date(v.validUntil).toLocaleDateString(ul === "en" ? "en-GB" : "nl-NL", { day: "numeric", month: "long", year: "numeric" }) : validUntilLabel(ul)}</b>
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        ) : null}
        {!!paid?.tipCents && (
          <p className="tipline">
            {L(`Fooi voor ${host.name.split(" ")[0]}`, `Tip for ${host.name.split(" ")[0]}`)}: <b>{eur(paid.tipCents, ul)}</b>
          </p>
        )}
        {paid?.saleId && paid.invoice && <InvoiceStatus saleId={paid.saleId} hostId={host.id} initial={paid.invoice} onStatus={(st) => setWaiting(st === "pending")} />}
        <p className="actions">
          {cart && (
            <button className="go" onClick={cart.onOpen} disabled={waiting}>
              {L("Winkelwagen afrekenen", "Pay for the cart")} ({cart.text})
            </button>
          )}
          <button className={cart ? "ghost" : "go"} onClick={onDone} disabled={waiting}>
            {L("Klaar, uitloggen", "Done, log out")}
          </button>
        </p>
        {waiting && <p className="note">{L("Wacht even tot de factuur is verstuurd.", "Please wait until the invoice has been sent.")}</p>}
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
  const L = useL();
  return (
    <div className="modal">
      <div className="panel">
        <h2>
          {name}
          {variant ? ` · ${variant}` : ""} {L("is op", "is sold out")}
        </h2>
        <p>{L("Melden dat dit op is?", "Report this as sold out?")}</p>
        <div className="row">
          <button className="ghost" onClick={onCancel}>
            {L("Annuleren", "Cancel")}
          </button>
          <button className="go" onClick={onReport}>
            {L("Ja, melden", "Yes, report")}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Groups shown under "Nog een ronde?" before "Toon alle". */
const ROUND_LIST = 6;
type PlayersStage = "mode" | "room" | "pick" | "other" | "add" | "mail";

// Players: add players to an existing booking. The price difference comes from the room price
// table (Quinbook room voucher items). Bookings come from a MOCKED route for now (/api/bookings);
// updating the booking in Quinbook is being researched by the quinbook stream.
function PlayersView({
  hostId,
  location,
  onAdd,
  onDone,
  flash,
  onRound,
}: {
  hostId: string;
  location: LocationId;
  onAdd: (line: Omit<CartLine, "qty">) => void;
  onDone: (message: string) => void;
  flash: (t: string, kind?: "ok" | "error") => void;
  /** "Nog een ronde?" (route 2); missing: switched off. */
  onRound?: (b: BookingInfo) => void;
}) {
  const L = useL();
  const ul = useUiLang();
  const [allRounds, setAllRounds] = useState(false);
  const [mailing, setMailing] = useState<string | null>(null);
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
    fetch("/api/players/quote", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostId, bookingRef: booking.ref, add: k }) })
      .then((r) => r.json())
      .then((q: PlayersQuote) => live && setPq({ key: quoteKey, q }))
      .catch(() => live && setPq({ key: quoteKey, q: { ok: false, reason: "unavailable", max: null, message: L("geen verbinding", "no connection") } }));
    return () => {
      live = false;
    };
  }, [booking, k, quoteKey]);

  const [bookingsKey, setBookingsKey] = useState(0);
  useEffect(() => {
    setList(null);
    fetch("/api/bookings", { cache: "no-store" })
      .then((r) => r.json())
      // Players buckets: "Speelt nu" includes groups just out of the room (grace, server-side).
      .then((d) => setList(((d.bookings ?? []) as BookingInfo[]).map((b) => ({ ...b, when: b.playersWhen ?? b.when }))))
      .catch(() => setList([]));
  }, [bookingsKey]);

  const MODES = {
    done: [L("Al gespeeld", "Already played"), L("Heeft al eerder vandaag gespeeld", "Played earlier today")],
    now: [L("Speelt nu", "Playing now"), L("Groep in een kamer of net klaar", "Group in a room or just finished")],
    next: [L("Moet nog beginnen", "Not started yet"), L("Groep die zo gaat spelen", "Group about to play")],
    other: [L("Ander e-mailadres", "Other email address"), L("Zoek de boeking op e-mail", "Find the booking by email")],
  } as const;
  const choose = (b: BookingInfo) => {
    setBooking(b);
    setK(1);
    setStage("add");
  };
  const back = () => {
    const prev: Record<PlayersStage, PlayersStage> = { mode: "mode", room: "mode", other: "mode", mail: "mode", pick: "room", add: mode === "other" ? "other" : "pick" };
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

  // Quinbook mails the booker the confirmation again, with the "Manage my booking" link (Rik, 2026-12-30).
  async function resend(b: BookingInfo) {
    setMailing(b.ref);
    try {
      const res = await fetch("/api/bookings/resend", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostId, bookingRef: b.ref }) }).catch(() => null);
      const d = (await res?.json().catch(() => null)) as { ok?: boolean; error?: string } | null;
      if (d?.error === "just_sent") return flash(L("Net al verstuurd. Laat de gast ook in de spam kijken.", "Just sent already. Ask the guest to check spam too."), "error");
      if (!res?.ok || !d?.ok) return flash(L("Mail versturen lukte niet. Probeer het opnieuw.", "Sending the email failed. Please try again."), "error");
      flash(L(`Mail verstuurd naar ${b.maskedEmail}`, `Email sent to ${b.maskedEmail}`));
      setStage("mode");
    } finally {
      setMailing(null);
    }
  }

  // "Nog een ronde?": groups that played or are playing, the latest first.
  const played = [...(list ?? [])].filter((b) => b.when !== "next").sort((a, b) => b.start.localeCompare(a.start));
  let title = L("Spelers toevoegen", "Add players");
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
        <div className="panel managetip">
          <div>
            <b>{L("Via Manage my booking kan de gast zelf wijzigingen aanbrengen zoals het aantal spelers veranderen.", "With Manage my booking guests can make changes themselves, such as changing the number of players.")}</b>
            <p>{L("De link staat in de bevestigingsmail. Mail kwijt? Stuur hem opnieuw.", "The link is in the confirmation email. Lost it? Send it again.")}</p>
          </div>
          <button className="ghost" onClick={() => setStage("mail")}>
            {L("Verstuur mail opnieuw", "Send email again")}
          </button>
        </div>
        {onRound && !!played.length && (
          <section className="rd-list">
            <h2>{L("Nog een ronde?", "One more round?")}</h2>
            {(allRounds ? played : played.slice(0, ROUND_LIST)).map((b) => (
              <button key={b.ref} className="guest" onClick={() => onRound(b)}>
                <span className="t">{hm(b.start)}</span>
                <span>
                  <b>{b.room}</b> · {b.when === "now" ? L("speelt nu", "playing now") : L("net klaar", "finished")}
                  <br />
                  <span className="e">
                    {b.shortName} · {b.players} {L("spelers", "players")}
                  </span>
                </span>
                <span className="tag now">{L("Nog een ronde?", "One more round?")}</span>
              </button>
            ))}
            {!allRounds && played.length > ROUND_LIST && (
              <button className="linkbtn" onClick={() => setAllRounds(true)}>
                {L(`Toon alle ${played.length} groepen`, `Show all ${played.length} groups`)}
              </button>
            )}
          </section>
        )}
      </>
    );
  if (stage === "mail") {
    title = L("Wie krijgt de mail?", "Who gets the email?");
    // Playing first (they are at the desk with an extra player), then still to start, then played.
    const order = { now: 0, next: 1, done: 2 };
    const rows = [...(list ?? [])].sort((a, b) => order[a.when] - order[b.when] || a.start.localeCompare(b.start));
    body = (
      <>
        <p className="note" style={{ marginTop: 0 }}>{L("Tik op de boeking: de bevestigingsmail gaat meteen naar de boeker.", "Tap the booking: the confirmation email goes to the booker right away.")}</p>
        {rows.map((b) => (
          <button key={b.ref} className="guest" disabled={mailing !== null || !b.maskedEmail} onClick={() => void resend(b)}>
            <span className="t">{hm(b.start)}</span>
            <span>
              <b>{b.shortName}</b> · {b.room}
              <br />
              <span className="e">{b.maskedEmail || L("Geen e-mailadres", "No email address")}</span>
            </span>
            <span className="tag">{mailing === b.ref ? L("Bezig…", "Sending…") : L("Verstuur", "Send")}</span>
          </button>
        ))}
        {list !== null && !list.length && <p className="note">{L("Geen boekingen vandaag.", "No bookings today.")}</p>}
      </>
    );
  }
  if (stage === "room") {
    title = L("Welke kamer?", "Which room?");
    body = (
      <>
        {list === null && <p className="note">{L("Boekingen laden…", "Loading bookings…")}</p>}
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
                <span className="sub">{x ? `${mode === "next" ? L("Begint", "Starts") : L("Gestart", "Started")} ${hm(x.start)}` : L("Geen boeking", "No booking")}</span>
              </button>
            );
          })}
        </div>
        {list !== null && !list.length && <p className="note">{L("Geen boekingen beschikbaar. Zoek op e-mailadres.", "No bookings available. Search by email address.")}</p>}
      </>
    );
  }
  if (stage === "pick") {
    title = L("Welke boeking?", "Which booking?");
    body = bookingsFor(list, room, mode).map((b) => (
        <button key={b.ref} className="guest" onClick={() => choose(b)}>
          <span className="t">{hm(b.start)}</span>
          <span>
            <b>{b.shortName}</b> · {b.players} {L("spelers", "players")}
            <br />
            <span className="e">{b.maskedEmail}</span>
          </span>
          <span className="tag">{L("Kies", "Choose")}</span>
        </button>
      ));
  }
  if (stage === "other") {
    title = L("Boeking zoeken", "Find booking");
    body = (
      <div className="panel" style={{ maxWidth: 560 }}>
        <label htmlFor="plmail" className="note">
          {L("E-mailadres van de boeker", "Email address of the booker")}
        </label>
        <input
          type="email"
          id="plmail"
          autoComplete="off"
          inputMode="email"
          value={email}
          placeholder={L("naam@voorbeeld.nl", "name@example.com")}
          onChange={(e) => {
            setEmail(e.target.value.trim());
            setMiss(false);
          }}
        />
        <div className="tot">
          <span className="note">{miss ? L("Geen boeking van vandaag op dit adres.", "No booking today for this address.") : ""}</span>
          <button className="go" disabled={!EMAIL_RE.test(email) || searching} onClick={find}>
            {L("Zoek", "Search")}
          </button>
        </div>
      </div>
    );
  }
  if (stage === "add" && booking) {
    title = L("+ speler", "+ player");
    const q = pq?.key === quoteKey ? pq.q : null;
    // Stepper capped by Quinbook's maximum for the room, which comes with every quote for this booking.
    const max = (pq?.key.startsWith(`${booking.ref}:`) ? pq.q.max : null) ?? booking.players + k;
    body = (
      <div className="panel" style={{ maxWidth: 620 }}>
        <span className="note">
          {booking.room} · {hm(booking.start)} · {booking.shortName} ({booking.maskedEmail})
        </span>
        <div className="line two-col" style={{ marginTop: 14 }}>
          <span>{L(`Nu: ${booking.players} spelers`, `Now: ${booking.players} players`)}</span>
          <b>{q?.ok ? eur(q.currentCents, ul) : "–"}</b>
        </div>
        <div className="line" style={{ gridTemplateColumns: "minmax(0,1fr) auto auto auto" }}>
          <span>{L("Erbij", "Add")}</span>
          <button className="qb" aria-label={L("Minder", "Less")} disabled={k <= 1} onClick={() => setK(k - 1)}>
            −
          </button>
          <b style={{ fontSize: 24, minWidth: 28, textAlign: "center" }}>{k}</b>
          <button className="qb" aria-label={L("Meer", "More")} disabled={booking.players + k >= max} onClick={() => setK(k + 1)}>
            +
          </button>
        </div>
        <div className="line two-col">
          <span>{L(`Wordt: ${booking.players + k} spelers`, `Becomes: ${booking.players + k} players`)}</span>
          <b>{q?.ok ? eur(q.newCents, ul) : "–"}</b>
        </div>
        {!q ? (
          <p className="note">{L("Prijs ophalen…", "Fetching price…")}</p>
        ) : q.ok && q.diffCents === 0 ? (
          // EUR 0 (e.g. same price tier, or floored): no card payment, confirm the change directly.
          <>
            <div className="tot">
              <div>
                <span className="note">{L("Bijbetalen", "To pay extra")}</span>
                <div className="amt">{L("Geen bijbetaling", "Nothing extra to pay")}</div>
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
                      setCommitError(d.error === "orders_disabled" || d.error === "DISABLED" ? L("Wijzigen staat live nog uit.", "Changing bookings is not live yet.") : L("Wijzigen lukte niet. Probeer het opnieuw of meld het bij de balie.", "The change failed. Try again or tell the desk."));
                      return;
                    }
                    onDone(L(`Boeking aangepast: ${booking.players} → ${booking.players + k} spelers`, `Booking changed: ${booking.players} → ${booking.players + k} players`));
                    setStage("mode");
                    setMode(null);
                    setRoom(null);
                    setBooking(null);
                  } finally {
                    setCommitting(false);
                  }
                }}
              >
                {committing ? L("Bezig…", "Working…") : L("Bevestig wijziging", "Confirm change")}
              </button>
            </div>
            {commitError && <p className="note bad">{commitError}</p>}
          </>
        ) : q.ok && q.diffCents < 100 ? (
          <p className="note bad">{L(`Bedrag te laag voor de pin (${eur(q.diffCents)}). Gebruik Vrij bedrag in de winkelwagen of reken bij de balie af.`, `Amount too low for the card reader (${eur(q.diffCents, "en")}). Use Free amount in the cart or pay at the desk.`)}</p>
        ) : q.ok ? (
          <div className="tot">
            <div>
              <span className="note">{L("Bijbetalen", "To pay extra")}</span>
              <div className="amt">{eur(q.diffCents, ul)}</div>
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
                  label: L(`+${k} speler${k > 1 ? "s" : ""} · ${booking.room}`, `+${k} player${k > 1 ? "s" : ""} · ${booking.room}`),
                  detail: `${hm(booking.start)} · ${booking.shortName} (${booking.players} → ${booking.players + k})`,
                });
                setStage("mode");
                setMode(null);
                setRoom(null);
                setBooking(null);
              }}
            >
              {L("In winkelwagen", "Add to cart")}
            </button>
          </div>
        ) : (
          <p className="note">
            {q.reason === "over_max"
              ? L("Maximaal aantal spelers voor deze kamer bereikt.", "Maximum number of players for this room reached.")
              : q.reason === "multi_item"
                ? L("Deze boeking heeft meerdere kamers. Laat dit via de balie of Vrij bedrag in de winkelwagen lopen.", "This booking has several rooms. Handle it at the desk or with Free amount in the cart.")
                : q.reason === "blocked"
                  ? (q.message ?? "")
                : q.reason === "unavailable"
                  ? L(`Prijs niet beschikbaar${q.message ? `: ${q.message}` : ""}.`, `Price not available${q.message ? `: ${q.message}` : ""}.`)
                  : L(`${booking.room} heeft geen prijs per speler in Quinbook.`, `${booking.room} has no price per player in Quinbook.`)}
          </p>
        )}
      </div>
    );
  }
  const crumbs = mode && stage !== "mode" ? `${MODES[mode][0]}${room && stage !== "room" && mode !== "other" ? ` › ${room}` : ""}` : "";
  return (
    <>
      <LiveLoader active={list === null && (stage === "room" || stage === "pick" || stage === "mail")} label={L("Boekingen ophalen", "Fetching bookings")} onRetry={() => setBookingsKey((n) => n + 1)} onClose={() => setStage("mode")} />
      <div className="top">
        <div>
          {stage !== "mode" && (
            <button className="back" onClick={back}>
              {L("‹ Terug", "‹ Back")}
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
  const L = useL();
  const ul = useUiLang();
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
            <b>{eur(variant.priceCents, ul)}</b> <span className="isku">Code {variant.sku}</span>
          </p>
          <div className="row">
            <button className="ghost" onClick={() => (setFound(null), setCode(""))}>
              {L("Andere code", "Other code")}
            </button>
            <button className="go" onClick={() => onSell(found)}>
              {soldOut ? L("Is op · melden", "Sold out · report") : L("In winkelwagen", "Add to cart")}
            </button>
          </div>
        </div>
      </div>
    );
  }
  return (
    <div className="modal" role="dialog" aria-label={L("Code van de care card", "Code on the care card")}>
      <div className="panel codepanel">
        <h2>{L("Code invoeren", "Enter code")}</h2>
        {miss && <p className="bad">{L("Onbekende code", "Unknown code")}</p>}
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
              <button key={k} className="ghost" aria-label={L("Wissen", "Delete")} onClick={() => press(k)}>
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
          {L("Annuleren", "Cancel")}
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
  const L = useL();
  const ul = useUiLang();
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
    <div className="modal" role="dialog" aria-label={L("Vrij bedrag", "Free amount")}>
      <div className="panel codepanel" style={{ maxWidth: 520 }}>
        <h2>{L("Vrij bedrag", "Free amount")}</h2>
        <div className="codedisplay">{eur(cents, ul)}</div>
        <div className="keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", "del", "0", "00"].map((k) => (
            <button key={k} className="ghost digit" aria-label={k === "del" ? L("Wissen", "Delete") : undefined} onClick={() => press(k)}>
              {k === "del" ? "⌫" : k}
            </button>
          ))}
        </div>
        <div className="row" style={{ marginBottom: 12 }}>
          {([9, 21] as const).map((r) => (
            <button key={r} className={vat === r ? "go" : "ghost"} style={{ minHeight: 52 }} onClick={() => setVat(r)}>
              {r}% {L("btw", "VAT")}
            </button>
          ))}
        </div>
        <input type="text" id="fnote" autoComplete="off" placeholder={L("Notitie (verplicht)", "Note (required)")} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} />
        <div className="row" style={{ marginTop: 14 }}>
          <button className="ghost" onClick={onClose}>
            {L("Annuleren", "Cancel")}
          </button>
          <button className="go" disabled={!ok} onClick={() => onAdd(cents, vat, note.trim())}>
            {L("In winkelwagen", "Add to cart")}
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
function PickupView({ hostId, flash }: { hostId: string; flash: (t: string, kind?: "ok" | "error") => void }) {
  const L = useL();
  const ul = useUiLang();
  const [orders, setOrders] = useState<PickupOrderView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sel, setSel] = useState<PickupOrderView | null>(null);
  const [qty, setQty] = useState<Record<number, number>>({});
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => {
    fetch("/api/pickup", { cache: "no-store" })
      .then((r) => r.json())
      .then((d: { orders?: PickupOrderView[]; error?: string; since?: string | null }) => {
        setError(d.error === "guest_data_locked" ? L("Pickup staat uit: toegang niet beveiligd", "Pickup is off: access not secured") : d.error ? L("Pickup niet beschikbaar", "Pickup not available") : null);
        setOrders(d.orders ?? []);
      })
      .catch(() => setError(L("Geen verbinding", "No connection")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ul]);
  useEffect(load, [load]);
  const today = new Date().toISOString().slice(0, 10);
  const label = (d: string) => (d.slice(0, 10) === today ? `${L("Vandaag", "Today")} ${d.slice(11, 16)}` : new Date(d).toLocaleDateString(ul === "en" ? "en-GB" : "nl-NL", { day: "numeric", month: "short" }));

  if (sel) {
    const chosen = sel.lines.filter((l) => (qty[l.iOrderItem] ?? 0) > 0);
    const give = async () => {
      if (sel.unpaid && !window.confirm(L("Nog niet betaald. Toch meegeven?", "Not paid yet. Hand over anyway?"))) return;
      setBusy(true);
      const res = await fetch("/api/pickup/collect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ collectId: crypto.randomUUID(), iOrder: sel.iOrder, hostId, lines: chosen.map((l) => ({ iOrderItem: l.iOrderItem, qty: qty[l.iOrderItem] })) }),
      }).catch(() => null);
      setBusy(false);
      const d = res ? await res.json().catch(() => ({})) : {};
      if (!res?.ok) return flash(d.error === "pickup_store_missing" ? L("Ophalen kan nog niet worden opgeslagen (OS)", "Pickups cannot be saved yet (OS)") : d.error === "too_many" || d.error === "not_open" ? L("Al meegegeven of gewijzigd", "Already handed over or changed") : L("Meegeven lukt niet", "Hand-over failed"), "error");
      flash(`${L("Meegegeven", "Handed over")}: ${chosen.map((l) => `${qty[l.iOrderItem]}x ${l.name}${l.size ? ` · ${l.size}` : ""}`).join(", ")}`);
      setSel(null);
      setQty({});
      load();
    };
    return (
      <>
        <button className="ghost" onClick={() => setSel(null)}>
          {L("‹ Terug", "‹ Back")}
        </button>
        <h1>{sel.shortName}</h1>
        <p className="note">
          {label(sel.date)}
          {sel.unpaid && <span className="tag warn"> {L("Nog betalen", "Still to pay")}</span>}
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
            {L("Meegegeven", "Handed over")}
          </button>
        </p>
      </>
    );
  }
  return (
    <>
      <LiveLoader active={orders === null && !error} label={L("Bestellingen ophalen", "Fetching orders")} onRetry={load} />
      <h1>Pickup</h1>
      {error && <p className="note">{error}</p>}
      {orders && !orders.length && !error && <p className="note">{L("Niets op te halen.", "Nothing to collect.")}</p>}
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
          <span className={`tag ${o.unpaid ? "warn" : ""}`}>{o.unpaid ? L("Nog betalen", "Still to pay") : "Open"}</span>
        </button>
      ))}
    </>
  );
}

function GearIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </svg>
  );
}

/** Tip for the logged-in host (Rik, 2026-12-15): one free amount, no presets, then "Toevoegen". */
function TipView({ firstName, current, onAdd }: { firstName: string; current: number | null; onAdd: (cents: number) => void }) {
  const L = useL();
  const ul = useUiLang();
  const [text, setText] = useState(current ? (current / 100).toFixed(2).replace(".", ",") : "");
  const cents = parseEuroCents(text);
  const valid = cents != null && cents >= 1 && cents <= TIP_MAX_CENTS;
  const add = () => {
    if (!valid) return;
    if (cents > TIP_CONFIRM_CENTS && !window.confirm(L(`Fooi van ${eur(cents, ul)}. Klopt dat?`, `Tip of ${eur(cents, ul)}. Is that right?`))) return;
    onAdd(cents);
  };
  return (
    <div className="center">
      <div className="tipview">
        <h1>{L(`Wil je ${firstName} extra waarderen?`, `Want to show ${firstName} some extra appreciation?`)}</h1>
        <p className="note">{L("Alle fooien gaan direct naar de hosts.", "All tips go straight to the hosts.")}</p>
        <form
          className="tipform"
          onSubmit={(e) => {
            e.preventDefault();
            add();
          }}
        >
          <label className="tipfield">
            <span aria-hidden="true">€</span>
            <input inputMode="decimal" autoComplete="off" placeholder="0,00" aria-label={L("Bedrag", "Amount")} value={text} onChange={(e) => setText(e.target.value)} />
          </label>
          <button className="go" disabled={!valid}>
            {current ? L("Aanpassen", "Update") : L("Toevoegen", "Add")}
          </button>
        </form>
        {text && !valid && <p className="note bad">{L("Vul een bedrag in, bijvoorbeeld 5 of 2,50.", "Enter an amount, for example 5 or 2.50.")}</p>}
      </div>
    </div>
  );
}

function TipIcon() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 21s-7-4.4-9.5-9A5.5 5.5 0 0 1 12 6a5.5 5.5 0 0 1 9.5 6c-2.5 4.6-9.5 9-9.5 9z" />
    </svg>
  );
}

/**
 * Pair a new Solo, one step per screen (Rik, 2026-12-15). Steps from SumUp's Cloud API guide:
 * log out on the Solo, venue Wi-Fi, Connections > API > Connect, then type the code it shows
 * (8-9 characters, case-sensitive, valid 5 minutes) and a name.
 */
function PairWizard({ hostId, onUse, onDone }: { hostId: string | null; onUse: (r: { id: string; name: string }) => void; onDone: () => void }) {
  const L = useL();
  const [step, setStep] = useState(0);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [paired, setPaired] = useState<{ id: string; name: string } | null>(null);
  const steps = [
    L("Op de Solo: Settings › About › Log out.", "On the Solo: Settings › About › Log out."),
    L("Connections › Wi-Fi: kies de wifi van deze locatie.", "Connections › Wi-Fi: pick this venue's Wi-Fi."),
    L("Connections › API › Connect. De Solo toont een code.", "Connections › API › Connect. The Solo shows a code."),
  ];
  async function submit() {
    setBusy(true);
    setError(null);
    const res = await fetch("/api/readers/pair", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: code.trim(), name: name.trim(), hostId }) }).catch(() => null);
    const data = res ? await res.json().catch(() => ({})) : {};
    setBusy(false);
    if (res?.ok && data.reader) {
      setPaired(data.reader);
      return setStep(4);
    }
    setError(
      data.error === "bad_code"
        ? L("De code heeft 8 of 9 tekens, precies zoals op de Solo.", "The code has 8 or 9 characters, exactly as on the Solo.")
        : data.error === "bad_name"
          ? L("Geef de Solo een naam.", "Give the Solo a name.")
          : data.error === "code_unknown"
            ? L("Code onbekend of verlopen (5 minuten). Staat de Solo op API › Connect? Vraag een nieuwe code.", "Code unknown or expired (5 minutes). Is the Solo on API › Connect? Get a new code.")
            : data.error === "refused"
              ? L("SumUp weigert. Is de Solo uitgelogd (Settings › About › Log out)?", "SumUp refused. Is the Solo logged out (Settings › About › Log out)?")
              : L("SumUp niet bereikbaar. Probeer opnieuw.", "SumUp not reachable. Try again."),
    );
  }
  return (
    <div className="modal" role="dialog" aria-label={L("Nieuwe Solo koppelen", "Pair a new Solo")}>
      <div className="panel codepanel readerpanel pairwizard">
        <p className="pairstep">{step < 4 ? L(`Stap ${step + 1} van 4`, `Step ${step + 1} of 4`) : L("Klaar", "Done")}</p>
        {step < 3 && (
          <>
            <h2>{steps[step]}</h2>
            <div className="row">
              <button className="ghost" onClick={() => (step === 0 ? onDone() : setStep(step - 1))}>
                {step === 0 ? L("Annuleren", "Cancel") : L("Terug", "Back")}
              </button>
              <button className="go" onClick={() => setStep(step + 1)}>
                {L("Volgende", "Next")}
              </button>
            </div>
          </>
        )}
        {step === 3 && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!busy) void submit();
            }}
          >
            <h2>{L("Typ de code van de Solo", "Type the code from the Solo")}</h2>
            <input type="text" className="paircode" value={code} onChange={(e) => setCode(e.target.value.replace(/\s/g, ""))} placeholder="AB12cd34" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} maxLength={9} aria-label={L("Code", "Code")} />
            <input type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder={L("Naam, bijv. Alchemist", "Name, e.g. Alchemist")} maxLength={40} aria-label={L("Naam", "Name")} />
            <p className="note">{L("Hoofdletters tellen. De code is 5 minuten geldig.", "Case matters. The code is valid for 5 minutes.")}</p>
            {error && <p className="bad">{error}</p>}
            <div className="row">
              <button type="button" className="ghost" onClick={() => setStep(2)}>
                {L("Terug", "Back")}
              </button>
              <button className="go" disabled={busy || code.trim().length < 8 || !name.trim()}>
                {busy ? L("Koppelen…", "Pairing…") : L("Koppelen", "Pair")}
              </button>
            </div>
          </form>
        )}
        {step === 4 && paired && (
          <>
            <h2>{L(`${paired.name} is gekoppeld`, `${paired.name} is paired`)}</h2>
            <div className="row">
              <button className="ghost" onClick={onDone}>
                {L("Klaar", "Done")}
              </button>
              <button className="go" onClick={() => onUse(paired)}>
                {L("Gebruik op deze iPad", "Use on this iPad")}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The toast: a confirmation fades by itself; a refusal or error stays until "OK" (Rik, 2026-12-15). */
function Toast({ toast, onClose }: { toast: { text: string; error: boolean } | null; onClose: () => void }) {
  return (
    <div className={`toast ${toast ? "show" : ""} ${toast?.error ? "err" : ""}`} role={toast?.error ? "alert" : "status"}>
      {toast?.text}
      {toast?.error && (
        <button className="toastok" onClick={onClose}>
          OK
        </button>
      )}
    </div>
  );
}

/** First use: where this iPad stands (Rik, 2026-12-16). Stored on the iPad; the host list follows. */
function LocationPicker({ onChoose }: { onChoose: (l: LocationId) => void }) {
  return (
    <div className="login">
      <h1>Waar staat deze iPad? | Where is this iPad?</h1>
      <div className="locpick">
        {(["beurs", "alchemist"] as const).map((l) => (
          <button key={l} className="go" onClick={() => onChoose(l)}>
            {l === "beurs" ? "Beurs" : "Alchemist"}
          </button>
        ))}
      </div>
    </div>
  );
}
