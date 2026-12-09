import "server-only";
import { HOST_LIST_DEFAULT, HOSTS, type HostListMode, L1NDA_HOST_LAYERS, L1NDA_LOCATION_LAYERS, TEST_HOST, type Host, type LocationId } from "@/config/app";
import { serverEnv } from "@/lib/env";
import { L1ndaError, rosterPeople } from "@/lib/l1nda";

// Who may log in. Demo: the placeholder list. Live: hosts from L1nda (names only) plus the
// Test Account. Every server route checks a hostId against this same directory.
// If L1nda fails in live mode, this throws: the tablet shows an error, never demo names.

const CACHE_MS = 15 * 60 * 1000; // rosters change slowly; protects L1nda when tablets refresh
const cache = new Map<string, { at: number; hosts: Host[] }>();

/**
 * Who may log in: env HOST_LIST ("recent" | "today") overrides the default. Seam for the OS
 * setting (After Sales > Settings): when the OS stores it, read it here instead of the env.
 */
export function hostListMode(): HostListMode {
  const v = (process.env.HOST_LIST ?? "").trim().toLowerCase();
  return v === "today" || v === "recent" ? v : HOST_LIST_DEFAULT;
}

export const l1ndaHostId = (id: number) => `l1nda-${id}`;

export async function hostDirectory(location: LocationId = serverEnv().defaultLocation): Promise<Host[]> {
  if (serverEnv().dataMode !== "live") return HOSTS;
  const hit = cache.get(`${location}:${hostListMode()}`);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.hosts;
  const mode = hostListMode();
  const people = await rosterPeople({ layerNames: L1NDA_HOST_LAYERS, todayLayers: L1NDA_LOCATION_LAYERS[location] });
  const hosts: Host[] = [
    TEST_HOST,
    ...people
      .filter((p) => mode === "recent" || p.today)
      .map((p) => ({ id: l1ndaHostId(p.id), name: p.name, ...(p.today ? { today: true } : {}) }))
      .sort((a, b) => a.name.localeCompare(b.name, "nl")),
  ];
  cache.set(`${location}:${mode}`, { at: Date.now(), hosts });
  return hosts;
}

/** The host with this id, or null. L1nda errors propagate (callers answer 503). */
export async function findHost(id: unknown, location?: LocationId): Promise<Host | null> {
  if (typeof id !== "string" || !id) return null;
  if (id === TEST_HOST.id) return TEST_HOST;
  return (await hostDirectory(location)).find((h) => h.id === id) ?? null;
}

export { L1ndaError };
