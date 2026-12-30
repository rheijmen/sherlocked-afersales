import { afterEach, describe, expect, it, vi } from "vitest";

// Bug 2026-12-15: the Alchemist iPad only knew the Beurs hosts. L1nda mocked: one Beurs and one
// Alchemist host rostered today; host list mode "today".
vi.mock("@/lib/l1nda", () => ({
  L1ndaError: class extends Error {},
  amsterdamDate: () => "2026-12-15",
  rosterPeople: async (opts: { todayLayers: string[] }) => [
    { id: 1, name: "Bea Beurs", layers: ["Vault"], today: opts.todayLayers.includes("Vault") },
    { id: 2, name: "Alex Alchemist", layers: ["Alchemist"], today: opts.todayLayers.includes("Alchemist") },
  ],
}));

afterEach(() => vi.unstubAllEnvs());
const live = () => {
  vi.stubEnv("DATA_MODE", "live");
  vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
  vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
  vi.stubEnv("HOST_LIST", "today");
  vi.stubEnv("APP_LOCATION", "beurs");
};

describe("hosts per location", () => {
  it("each location's list has its own roster", async () => {
    live();
    const { hostDirectory } = await import("@/lib/hosts");
    expect((await hostDirectory("beurs")).map((h) => h.name)).toEqual(["Bea Beurs"]);
    expect((await hostDirectory("alchemist")).map((h) => h.name)).toEqual(["Alex Alchemist"]);
  });
  it("an Alchemist host is found by every route, also without the iPad's location", async () => {
    live();
    const { findHost } = await import("@/lib/hosts");
    expect((await findHost("l1nda-2", "alchemist"))?.name).toBe("Alex Alchemist");
    expect((await findHost("l1nda-2"))?.name).toBe("Alex Alchemist");
    expect((await findHost("l1nda-1", "alchemist"))?.name).toBe("Bea Beurs");
    expect(await findHost("l1nda-9")).toBeNull();
  });
});
