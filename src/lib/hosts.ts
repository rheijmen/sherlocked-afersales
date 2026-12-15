import "server-only";
import { HOST_LIST_DEFAULT, LOCATION_IDS, HOSTS, type HostListMode, L1NDA_HOST_LAYERS, L1NDA_LOCATION_LAYERS, TEST_HOST, type Host, type LocationId } from "@/config/app";
import { serverEnv } from "@/lib/env";
import { L1ndaError, rosterPeople } from "@/lib/l1nda";
import { osDb, osDbEnabled } from "@/lib/os-db";

// Who may log in. Demo: the placeholder list. Live: hosts from L1nda (names only) plus the
// Test Account. Every server route checks a hostId against this same directory.
// If L1nda fails in live mode, this throws: the tablet shows an error, never demo names.

const CACHE_MS = 15 * 60 * 1000; // rosters change slowly; protects L1nda when tablets refresh
const cache = new Map<string, { at: number; hosts: Host[] }>();

/** Env fallback: HOST_LIST ("recent" | "today"), else the default. */
export function hostListModeFromEnv(): HostListMode {
  const v = (process.env.HOST_LIST ?? "").trim().toLowerCase();
  return v === "today" || v === "recent" ? v : HOST_LIST_DEFAULT;
}

/**
 * Who may log in. With the OS database on: Sherlocked OS > After Sales > Settings
 * (app_settings key 'aftersales', json->>'hostListMode'; anything but 'today' = recent, os stream
 * PR 32). Without it, or if that read fails: the env fallback.
 */
let modeCache: { at: number; mode: HostListMode } | null = null;
export async function hostListMode(): Promise<HostListMode> {
  if (!osDbEnabled()) return hostListModeFromEnv();
  if (modeCache && Date.now() - modeCache.at < 60_000) return modeCache.mode; // one read per minute
  const mode = await readOsHostListMode();
  modeCache = { at: Date.now(), mode };
  return mode;
}

async function readOsHostListMode(): Promise<HostListMode> {
  try {
    const rows = await (await osDb()).query(`select json->>'hostListMode' as mode from app_settings where key = $1`, ["aftersales"]);
    if (!rows.length) return hostListModeFromEnv();
    return rows[0].mode === "today" ? "today" : "recent";
  } catch (e) {
    console.error("OS host list setting unreadable, using env fallback", e instanceof Error ? e.message : e);
    return hostListModeFromEnv();
  }
}

export const l1ndaHostId = (id: number) => `l1nda-${id}`;

export async function hostDirectory(location: LocationId = serverEnv().defaultLocation): Promise<Host[]> {
  if (serverEnv().dataMode !== "live") return HOSTS;
  const mode = await hostListMode();
  const hit = cache.get(`${location}:${mode}`);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.hosts;
  const people = await rosterPeople({ layerNames: L1NDA_HOST_LAYERS, todayLayers: L1NDA_LOCATION_LAYERS[location] });
  const hosts: Host[] = [
    ...(serverEnv().testHostEnabled ? [TEST_HOST] : []),
    ...people
      .filter((p) => mode === "recent" || p.today)
      .map((p) => ({ id: l1ndaHostId(p.id), name: p.name, ...(p.today ? { today: true } : {}) }))
      .sort((a, b) => a.name.localeCompare(b.name, "nl")),
  ];
  cache.set(`${location}:${mode}`, { at: Date.now(), hosts });
  return hosts;
}

/**
 * The host with this id, or null. L1nda errors propagate (callers answer 503).
 * Looks in the given location's list first, then in the other locations' lists: a host on the
 * Alchemist iPad is valid for every route even when a route does not know the iPad's location
 * (bug 2026-12-15: the Alchemist iPad only knew Beurs hosts).
 */
export async function findHost(id: unknown, location?: LocationId): Promise<Host | null> {
  if (typeof id !== "string" || !id) return null;
  // Off (TEST_HOST_ENABLED unset in live mode): the test host does not exist for any route.
  if (id === TEST_HOST.id) return serverEnv().testHostEnabled ? TEST_HOST : null;
  const first = location ?? serverEnv().defaultLocation;
  for (const loc of [first, ...LOCATION_IDS.filter((l) => l !== first)]) {
    const hit = (await hostDirectory(loc)).find((h) => h.id === id);
    if (hit) return hit;
  }
  return null;
}

export { L1ndaError };
