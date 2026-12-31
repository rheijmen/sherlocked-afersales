import "server-only";

// L1nda (rostering) read-only client: who are the hosts. Server-side only; the API key
// never reaches the browser.
//
// Proven (rheijmen/sherlocked-hostcockpit spike, test 3; re-checked 2026-12-09, GET only):
// header "Authorization: ApiKey <key>"; rooms are "layers" (GET /api/layers/ -> {pk, name});
// GET /api/metrics/layers/{pk}/employees/?from=YYYY-MM-DD&to=YYYY-MM-DD&include_shifts=true
// lists each employee with shifts in that range (max 31 days). Spec: L1NDA Public API 1.0.0.
//
// Privacy: the key can read far more (/api/employees has addresses, phones, contracts). We never
// call that endpoint, and from the metrics call we keep ONLY id + first/middle/last name.

export class L1ndaError extends Error {
  constructor(
    message: string,
    /** "missing_key": no L1NDA_API_KEY; "auth": key refused; "unreachable": anything else. */
    public kind: "missing_key" | "auth" | "unreachable",
  ) {
    super(message);
    this.name = "L1ndaError";
  }
}

export type L1ndaPerson = { id: number; name: string; layers: string[]; today: boolean };

type Layer = { pk: number; name: string };
type MetricsEmployee = {
  employee: { id: number; first_name?: string | null; middle_name?: string | null; last_name?: string | null };
  shifts?: { date?: string }[];
};

const base = () => (process.env.L1NDA_BASE_URL || "https://sherlocked.l1nda.nl").trim().replace(/\/$/, "");
const key = () => (process.env.L1NDA_API_KEY ?? "").trim();

export const l1ndaConfigured = () => !!key();

async function get<T>(path: string): Promise<T> {
  if (!key()) throw new L1ndaError("L1NDA_API_KEY is not set", "missing_key");
  let res: Response;
  try {
    res = await fetch(`${base()}${path}`, {
      headers: { Accept: "application/json", Authorization: `ApiKey ${key()}` },
      cache: "no-store",
      redirect: "manual", // a login redirect means the key was not accepted
    });
  } catch (e) {
    throw new L1ndaError(`L1nda not reachable: ${e instanceof Error ? e.message : String(e)}`, "unreachable");
  }
  if (res.status === 401 || res.status === 403 || (res.status >= 300 && res.status < 400)) throw new L1ndaError(`L1nda refused the key (HTTP ${res.status})`, "auth");
  if (!res.ok) throw new L1ndaError(`L1nda HTTP ${res.status} on ${path.replace(/\?.*/, "")}`, "unreachable");
  try {
    return (await res.json()) as T;
  } catch {
    throw new L1ndaError("L1nda returned no JSON (key not accepted?)", "auth");
  }
}

/** Full name from L1nda's parts ("Daan" + "de" + "Groot"). Nothing else leaves this module. */
export function fullName(e: MetricsEmployee["employee"]): string {
  return [e.first_name, e.middle_name, e.last_name].map((s) => (s ?? "").trim()).filter(Boolean).join(" ");
}

/** YYYY-MM-DD in Amsterdam time. */
export function amsterdamDate(d: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

/**
 * Everyone with a shift on one of `layerNames` (matched case-insensitive on the start of the
 * layer name) between today-30 and today. `todayLayers`: layers whose shifts today mark a person
 * as "on the roster today" (used to show them first).
 */
export async function rosterPeople(opts: { layerNames: string[]; todayLayers: string[]; now?: Date }): Promise<L1ndaPerson[]> {
  const now = opts.now ?? new Date();
  const to = amsterdamDate(now);
  const fromD = new Date(now.getTime() - 30 * 24 * 3600 * 1000);
  const from = amsterdamDate(fromD);
  const match = (name: string, list: string[]) => list.some((l) => name.toLowerCase().startsWith(l.toLowerCase()));

  const layers = (await get<Layer[]>("/api/layers/")).filter((l) => match(l.name, opts.layerNames));
  if (!layers.length) throw new L1ndaError(`none of the L1nda layers ${opts.layerNames.join(", ")} exist`, "unreachable");

  const people = new Map<number, L1ndaPerson>();
  // One metrics call per layer, in parallel (sequential took ~0.9 s per layer; measured 2026-12-10).
  const results = await Promise.all(
    layers.map((layer) => get<{ data?: { employees?: MetricsEmployee[] } }>(`/api/metrics/layers/${layer.pk}/employees/?from=${from}&to=${to}&include_shifts=true`)),
  );
  for (const [i, layer] of layers.entries()) {
    const r = results[i];
    for (const row of r.data?.employees ?? []) {
      const id = row.employee?.id;
      const name = row.employee ? fullName(row.employee) : "";
      if (!Number.isInteger(id) || !name) continue;
      const p = people.get(id) ?? { id, name, layers: [], today: false };
      if (!p.layers.includes(layer.name)) p.layers.push(layer.name);
      if (match(layer.name, opts.todayLayers) && (row.shifts ?? []).some((s) => s.date === to)) p.today = true;
      people.set(id, p);
    }
  }
  return [...people.values()];
}

/**
 * Shifts per layer between two dates (YYYY-MM-DD, at most 31 days), for "is there a host on this room?".
 * Only layer name and times leave this module, never who works.
 */
export async function layerShifts(from: string, to: string): Promise<{ layer: string; from: string; to: string }[]> {
  type Row = { shifts?: { layer?: { name?: string | null } | null; datetime_from?: string | null; datetime_to?: string | null }[] | null };
  const r = await get<{ data?: { employees?: Row[] } }>(`/api/metrics/affiliates/1/employees/?from=${from}&to=${to}&include_shifts=true`);
  if (!Array.isArray(r.data?.employees)) throw new L1ndaError("L1nda gave no roster", "unreachable");
  return r.data.employees.flatMap((e) => (e.shifts ?? []).flatMap((s) => (s.layer?.name && s.datetime_from && s.datetime_to ? [{ layer: s.layer.name, from: s.datetime_from, to: s.datetime_to }] : [])));
}
