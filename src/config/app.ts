// App configuration that is not secret and safe to ship to the browser.
// Hosts and locations live here "as config for now" (phase 1 skeleton); later
// they move to Sherlocked OS > After Sales or the app's own database.

export type LocationId = "beurs" | "alchemist";
export const LOCATION_IDS: LocationId[] = ["beurs", "alchemist"];

/** An untrusted location value -> a known location, or null (security review 2026-12-15). */
export function parseLocation(v: unknown): LocationId | null {
  return v === "beurs" || v === "alchemist" ? v : null;
}

export const LOCATIONS: Record<LocationId, { id: LocationId; name: string }> = {
  beurs: { id: "beurs", name: "Beurs" },
  alchemist: { id: "alchemist", name: "The Alchemist" },
};

export type Host = {
  /** Stable id, stored on every sale (commission attribution). Never reuse an id. */
  id: string;
  name: string;
  /** Sees the Test category (and Specials everywhere). Test sales use TEST- items only. */
  test?: boolean;
  /** On today's L1nda roster at this location (shown first on the login screen). */
  today?: boolean;
};

/**
 * L1nda layers (rooms) whose people are hosts. In live mode the login list is everyone with a
 * shift on one of these layers in the last 31 days, plus the Test Account (Rik, 2026-12-09;
 * the choice between this and "only today's roster" is open). Matched on the start of the name.
 */
export const L1NDA_HOST_LAYERS = ["Architect", "Vault", "Sherlock's Brain Fog", "Alchemist", "Parlay", "Reset Shifts"];
/**
 * Who may log in (live): "recent" = everyone with a host-layer shift in the last 31 days (Rik,
 * 2026-12-09: "Alle hosts"), today's roster first; "today" = only today's roster at this location.
 * The Test Account is always there.
 */
export type HostListMode = "recent" | "today";
/** Default when nothing else is set. Later set from Sherlocked OS (After Sales > Settings; Rik, 2026-12-09). */
export const HOST_LIST_DEFAULT: HostListMode = "recent";
/** Layers that count as "today at this location". */
export const L1NDA_LOCATION_LAYERS: Record<LocationId, string[]> = {
  beurs: ["Architect", "Vault", "Sherlock's Brain Fog", "Parlay"],
  alchemist: ["Alchemist"],
};

/** The test host (EUR 1 tests). Live mode: only with TEST_HOST_ENABLED=1, and only test items and giveaways. */
export const TEST_HOST: Host = { id: "test", name: "Test Account", test: true };

// Demo mode only: PLACEHOLDER names (same fake names as the prototype). Live mode reads L1nda.
export const HOSTS: Host[] = [
  TEST_HOST,
  { id: "h-anouk-bakker", name: "Anouk Bakker" },
  { id: "h-jesse-bos", name: "Jesse Bos" },
  { id: "h-mila-brouwer", name: "Mila Brouwer" },
  { id: "h-daan-de-groot", name: "Daan de Groot" },
  { id: "h-sara-hendriks", name: "Sara Hendriks" },
  { id: "h-noah-jansen", name: "Noah Jansen" },
  { id: "h-lotte-kok", name: "Lotte Kok" },
  { id: "h-finn-meijer", name: "Finn Meijer" },
  { id: "h-eva-mulder", name: "Eva Mulder" },
  { id: "h-thijs-peters", name: "Thijs Peters" },
  { id: "h-iris-smit", name: "Iris Smit" },
  { id: "h-ruben-visser", name: "Ruben Visser" },
  { id: "h-fleur-de-wit", name: "Fleur de Wit" },
];

/**
 * Quinbook items shown in the Test category (test hosts only) by iSku, whatever their Quinbook
 * category. Empty: TEST-VOUCHER (238525) was deleted in Quinbook on 2026-12-16 (quinbook stream).
 */
export const TEST_SKUS: number[] = [];

/**
 * VAT rate (%) per Quinbook tax group. The live stock API returns taxrate 0 for every item, so the
 * rate comes from iTaxgroup. Rate as Quinbook charges it (order evidence, 2026-12-10; quinbook
 * stream, x-request-id 50805f170fcb46049e1ad569e0cf8a16): 13136 "In Person Players" = 9% (vouchers,
 * TEST-VOUCHER), 14214 "Products" = 21% (all clothing and shop items). The project note said 9% for
 * everything; the accountant has not confirmed. Any other group is unknown: a sale with such an item
 * is refused at start (never logged as 0%).
 */
export const TAX_GROUP_RATES: Record<number, number> = { 13136: 9, 14214: 21 };

export type AppCategoryId = "vouchers" | "players" | "clothing" | "shop" | "specials" | "test";

export type AppCategory = {
  id: AppCategoryId;
  name: string;
  /**
   * Quinbook category names (case-insensitive) whose items show in this app category. The
   * "Aftersale " prefix used in Quinbook is ignored, so "Clothing" matches "Aftersale Clothing"
   * (live read 2026-12-08: Aftersale Vouchers / Clothing / Shop / Specials exist; no Test category).
   */
  quinbook: string[];
  /** Only for test hosts, or (specials) at the Alchemist location. */
  visibility: "all" | "test" | "alchemist-or-test";
  /** Group items named "<main article> | <size or colour>" into one tile with a variant picker. */
  sized?: boolean;
  /** Not an item list but a flow: "players" adds players to an existing booking. */
  flow?: "players";
};

export const CATEGORIES: AppCategory[] = [
  // Rail order (Rik, 2026-12-09): Players, Vouchers, Clothing, Shop.
  { id: "players", name: "Players", quinbook: [], visibility: "all", flow: "players" },
  { id: "vouchers", name: "Vouchers", quinbook: ["Vouchers", "Beurs app - Vouchers"], visibility: "all" },
  { id: "clothing", name: "Clothing", quinbook: ["Clothing", "Beurs app - Clothing"], visibility: "all", sized: true },
  // Was "Home"; renamed to "Shop" by Rik on 2026-12-08.
  { id: "shop", name: "Shop", quinbook: ["Shop", "Beurs app - Shop"], visibility: "all" },
  { id: "specials", name: "Specials", quinbook: ["Specials", "Beurs app - Specials"], visibility: "alchemist-or-test", sized: true },
  { id: "test", name: "Test", quinbook: ["Test", "Beurs app - Test"], visibility: "test" },
];

export function visibleCategories(host: Host | null, location: LocationId): AppCategory[] {
  return CATEGORIES.filter((c) => {
    if (c.visibility === "all") return true;
    if (c.visibility === "test") return !!host?.test;
    return location === "alchemist" || !!host?.test;
  });
}

/** Rooms the voucher is valid for; also the rooms in the guest picker. */
// Fixed display order (Rik, 2026-12-08), used in every room picker and the room prices modal. Not Quinbook's order.
export const ROOMS = ["The Architect", "The Vault", "The Alchemist", "Sherlock's Brain Fog"] as const;

/**
 * Players flow (Rik, 2026-12-11: "uitloop tot het volgende slot. Dan zitten we safe."): a group stays under
 * "Speelt nu" until the next booked group in the same room starts. Cap for the last group of the day or a
 * long gap: computed end + PLAYERS_NOW_GRACE_MINUTES (whole minutes 0..120, default 90; proposal, Rik to
 * confirm). The voucher picker keeps "Net klaar".
 */
export const PLAYERS_NOW_GRACE_MINUTES_DEFAULT = 90;
export function playersNowGraceMinutes(env: Record<string, string | undefined> = process.env): number {
  const raw = (env.PLAYERS_NOW_GRACE_MINUTES ?? "").trim();
  const n = Number(raw);
  return raw !== "" && Number.isInteger(n) && n >= 0 && n <= 120 ? n : PLAYERS_NOW_GRACE_MINUTES_DEFAULT;
}

/**
 * Quinbook iEvent per room and the game length (minutes), as the host cockpit uses them
 * (rheijmen/sherlocked-hostcockpit lib/rooms.js, 2026-12-09). Used for today's guest list.
 */
export const ROOM_EVENTS: Record<number, { room: (typeof ROOMS)[number]; gameMinutes: number }> = {
  12943: { room: "The Architect", gameMinutes: 60 },
  12770: { room: "The Vault", gameMinutes: 80 },
  14287: { room: "The Alchemist", gameMinutes: 90 },
  21097: { room: "Sherlock's Brain Fog", gameMinutes: 75 },
};

/** Payment retries on the reader after a decline, before the sale is dropped. */
export const MAX_PAYMENT_ATTEMPTS = 3;

/** How long the tablet trusts its cached catalogue before fetching a fresh one. */
export const CATALOGUE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/** Voucher validity in months (Quinbook item setting, Rik 2026-12-08). Display only. */
export const VOUCHER_VALIDITY_MONTHS = 36;

/**
 * Items the host may also give away for free (promo; Rik, 2026-12-09). Matched on the start of the
 * item name, case-insensitive ("Tote bag" matches "Tote bag Black - Print Gold"). Same Quinbook item,
 * same stock; the giveaway line costs EUR 0.00 and carries no commission.
 */
export const GIVEAWAY_ITEMS = ["tote bag"];
export const allowsGiveaway = (name: string) => GIVEAWAY_ITEMS.some((g) => name.trim().toLowerCase().startsWith(g));

/** Report category of a sale line in Sherlocked OS (fixed list agreed with the os stream, 2026-12-09). */
export type ReportCategory = "vouchers" | "players" | "clothing" | "shop" | "specials" | "free_amount" | "round_today" | "next_visit" | "test";
// An item in several tabs (Tote bag in Clothing and Shop) reports under the tab it was sold from
// (Rik via the os stream, 2026-12-10); there is no fixed report category.
export function reportCategoryFor(_name: string, appCategory: AppCategoryId): ReportCategory {
  return appCategory === "players" ? "players" : appCategory;
}

/** SumUp declines card payments under EUR 1.00. */
export const MIN_CARD_AMOUNT_CENTS = 100;

/** Surname used for the login letter: skips Dutch particles ("de", "van", ...). */
export function surname(name: string): string {
  const parts = name.split(" ").filter((w) => !/^(de|van|der|den|het|ter|te)$/i.test(w));
  return parts.slice(1).join(" ") || name;
}

const PARTICLE = /^(de|van|der|den|het|ter|te)$/i;
const initial = (w: string | undefined) => (w ?? "").trim().charAt(0).toLocaleUpperCase("nl-NL");

/**
 * The login letters a host is found under (Rik, 2026-12-21: many hosts look for their first name):
 * the first name, the surname without particles ("Daan de Groot" -> G), and, when the surname starts
 * with a particle, that particle's letter too ("de Groot" -> D), because people file themselves both ways.
 */
export function loginLetters(name: string): Set<string> {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const out = new Set<string>();
  if (!words.length) return out;
  out.add(initial(words[0]));
  out.add(initial(surname(name)));
  if (words.length > 1 && PARTICLE.test(words[1])) out.add(initial(words[1]));
  out.delete("");
  return out;
}

/** Hosts for one login letter: rostered today first, then by first name; each host once. */
export function hostsForLetter<H extends { name: string; today?: boolean }>(hosts: H[], letter: string): H[] {
  return hosts
    .filter((h) => loginLetters(h.name).has(letter))
    .sort((a, b) => Number(!!b.today) - Number(!!a.today) || a.name.localeCompare(b.name, "nl-NL"));
}

/**
 * Voucher cards at the desk (Rik, 2026-12-15: four cards, 100/150/200/250). Keyed by CREDIT in cents,
 * not by Quinbook item, so a swapped item keeps its text. Which vouchers show is decided in Quinbook
 * (visibleOffline); a credit missing here simply shows no coverage line.
 * coverage: [nl, en], one muted line at the bottom of the card. mostChosen: gold border + pill.
 */
export const VOUCHER_CARDS: Record<number, { coverage: [string, string]; mostChosen?: boolean }> = {
  10000: { coverage: ["Sherlock's Brain Fog, 2 spelers", "Sherlock's Brain Fog, 2 players"] },
  15000: { coverage: ["Brain Fog tot 5 spelers · The Architect 2-3 (doordeweeks)", "Brain Fog up to 5 players · The Architect 2-3 (weekdays)"] },
  20000: { coverage: ["The Architect, elke groep · The Vault 4 spelers (doordeweeks)", "The Architect, any group · The Vault 4 players (weekdays)"], mostChosen: true },
  25000: { coverage: ["The Vault, elke groep · The Alchemist bijna altijd", "The Vault, any group · The Alchemist almost always"] },
};
