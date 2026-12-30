import { afterEach, describe, expect, it, vi } from "vitest";
import { fullName, rosterPeople } from "@/lib/l1nda";

// L1nda answers stubbed: no network. Shapes as seen live on 2026-12-09 (field names only).
const layers = [
  { pk: 1, name: "Agenda", order: 0 },
  { pk: 47, name: "Architect", order: 1 },
  { pk: 48, name: "Vault", order: 2 },
  { pk: 50, name: "Alchemist", order: 3 },
];
const emp = (id: number, first: string, last: string, dates: string[], middle: string | null = null) => ({
  employee: { platform: "l1nda", id, first_name: first, middle_name: middle, last_name: last, role: "x", contract: "secret", number: "123" },
  total: { realized_cost: 99 },
  shifts: dates.map((date) => ({ id: 1, date, realized_cost: 50 })),
});
const metrics: Record<number, unknown[]> = {
  47: [emp(7, "Zoë", "Vries", ["2026-12-09"], "de"), emp(3, "Bram", "Aalders", ["2026-12-01"])],
  48: [emp(7, "Zoë", "Vries", ["2026-12-02"], "de")],
  50: [emp(5, "Anna", "Bakker", ["2026-12-09"])],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("hosts from L1nda (metrics per room layer)", () => {
  it("keeps only id + full name, merges layers, flags today's roster at this location", async () => {
    vi.stubEnv("L1NDA_API_KEY", "test-key");
    const calls: string[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push(url);
      expect((init.headers as Record<string, string>).Authorization).toBe("ApiKey test-key");
      const u = new URL(url);
      if (u.pathname === "/api/layers/") return new Response(JSON.stringify(layers));
      const pk = Number(u.pathname.split("/")[4]);
      return new Response(JSON.stringify({ data: { employees: metrics[pk] ?? [] } }));
    });
    const people = await rosterPeople({ layerNames: ["Architect", "Vault", "Alchemist"], todayLayers: ["Architect", "Vault"], now: new Date("2026-12-09T12:00:00Z") });
    expect(people.sort((a, b) => a.id - b.id)).toEqual([
      { id: 3, name: "Bram Aalders", layers: ["Architect"], today: false },
      { id: 5, name: "Anna Bakker", layers: ["Alchemist"], today: false }, // today, but not at this location
      { id: 7, name: "Zoë de Vries", layers: ["Architect", "Vault"], today: true },
    ]);
    expect(calls.some((c) => c.includes("/api/employees"))).toBe(false); // never the full staff records
    expect(calls.filter((c) => c.includes("/metrics/")).every((c) => c.includes("from=2026-11-09&to=2026-12-09"))).toBe(true);
  });

  it("fails clearly without a key or when the key is refused", async () => {
    vi.stubEnv("L1NDA_API_KEY", "");
    await expect(rosterPeople({ layerNames: ["Architect"], todayLayers: [] })).rejects.toMatchObject({ kind: "missing_key" });
    vi.stubEnv("L1NDA_API_KEY", "k");
    vi.stubGlobal("fetch", async () => new Response("<html>login</html>", { status: 200 }));
    await expect(rosterPeople({ layerNames: ["Architect"], todayLayers: [] })).rejects.toMatchObject({ kind: "auth" });
  });

  it("builds full names with particles", () => {
    expect(fullName({ id: 1, first_name: "Daan", middle_name: "de", last_name: "Groot" })).toBe("Daan de Groot");
  });
});

describe("L1nda metrics calls run in parallel (2026-12-10)", () => {
  it("starts every layer's metrics call before the first one finishes", async () => {
    vi.stubEnv("L1NDA_API_KEY", "test-key");
    let inFlight = 0;
    let peak = 0;
    vi.stubGlobal("fetch", async (url: string) => {
      const u = new URL(url);
      if (u.pathname === "/api/layers/") return new Response(JSON.stringify(layers));
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 20));
      inFlight--;
      const pk = Number(u.pathname.split("/")[4]);
      return new Response(JSON.stringify({ data: { employees: metrics[pk] ?? [] } }));
    });
    await rosterPeople({ layerNames: ["Architect", "Vault", "Alchemist"], todayLayers: ["Architect"] });
    expect(peak).toBe(3);
  });
});
