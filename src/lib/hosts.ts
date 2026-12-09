import "server-only";
import { HOSTS, type Host } from "@/config/app";

// Host list from L1NDA, Sherlocked's time-registration system (source of truth for who works
// here, Rik 2026-12-08). Facts, auth and endpoints: docs/integrations/l1nda.md.
//   GET /api/employees/?status=active                                   -> all active employees
//   GET /api/metrics/affiliates/1/employees/?from&to&include_shifts=true -> who is rostered today
// Auth header: "Authorization: ApiKey <L1NDA_API_KEY>" (not Bearer).
// All active employees can sell (a host who steps in must not be blocked); rostered today
// come first. Without L1NDA_API_KEY (demo, local dev) the placeholder list is used.

const BASE = (process.env.L1NDA_BASE_URL || "https://sherlocked.l1nda.nl").replace(/\/$/, "");
const TTL_MS = 10 * 60 * 1000;
const TEST_HOST = HOSTS.find((h) => h.test)!;

type L1ndaEmployee = { id: number; full_name?: string; first_name?: string; last_name?: string; status?: string };
type L1ndaMetrics = { data?: { employees?: { employee?: { id?: number }; shifts?: unknown[] }[] } };

let cache: { at: number; hosts: Host[] } | null = null;

async function l1nda<T>(path: string): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Accept: "application/json", Authorization: `ApiKey ${process.env.L1NDA_API_KEY}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`L1NDA ${res.status} on ${path.split("?")[0]}`);
  return (await res.json()) as T;
}

function amsterdamToday(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(now); // YYYY-MM-DD
}

export function hostsFromL1nda(employees: L1ndaEmployee[], rosteredIds: Set<number>): Host[] {
  const list = employees
    .filter((e) => (e.status ?? "ACTIVE").toUpperCase() === "ACTIVE")
    .map((e): Host => {
      const name = (e.full_name || [e.first_name, e.last_name].filter(Boolean).join(" ")).replace(/\s+/g, " ").trim();
      return { id: `l1nda-${e.id}`, name: name || `Medewerker ${e.id}`, ...(rosteredIds.has(e.id) ? { today: true } : {}) };
    });
  list.sort((a, b) => Number(!!b.today) - Number(!!a.today) || a.name.localeCompare(b.name, "nl"));
  return [TEST_HOST, ...list];
}

/** All hosts who may sell. Cached 10 minutes; on an L1NDA error the last good list is kept. */
export async function getHosts(): Promise<Host[]> {
  if (!process.env.L1NDA_API_KEY) return HOSTS;
  if (cache && Date.now() - cache.at < TTL_MS) return cache.hosts;
  try {
    const today = amsterdamToday();
    const [employees, metrics] = await Promise.all([
      l1nda<L1ndaEmployee[]>("/api/employees/?status=active"),
      l1nda<L1ndaMetrics>(`/api/metrics/affiliates/1/employees/?from=${today}&to=${today}&include_shifts=true`).catch(() => ({}) as L1ndaMetrics),
    ]);
    const rostered = new Set(
      (metrics.data?.employees ?? []).filter((e) => (e.shifts ?? []).length > 0).map((e) => Number(e.employee?.id)),
    );
    cache = { at: Date.now(), hosts: hostsFromL1nda(employees, rostered) };
    return cache.hosts;
  } catch (e) {
    console.error("L1NDA host list failed", e instanceof Error ? e.message : e);
    if (cache) return cache.hosts;
    return [TEST_HOST]; // never fall back to fake names in live mode
  }
}

export async function findHost(id: string | undefined | null): Promise<Host | null> {
  if (!id) return null;
  return (await getHosts()).find((h) => h.id === id) ?? null;
}
