import { describe, expect, it } from "vitest";
import { eur, eurShort, maskEmail, shortName } from "@/lib/format";
import { hostsForLetter, loginLetters, surname, visibleCategories, HOSTS } from "@/config/app";

describe("format", () => {
  it("formats euros from cents", () => {
    expect(eur(12750)).toBe("€ 127,50");
    expect(eur(12750, "en")).toBe("€127.50");
    expect(eurShort(15000)).toBe("€150");
    expect(eurShort(10625)).toBe("€106,25");
  });
  it("masks emails so the guest recognises but bystanders cannot read them", () => {
    expect(maskEmail("sanne.vermeulen@gmail.com")).toBe("sa***********en@gmail.com");
    expect(maskEmail("abc@x.nl")).toBe("a***@x.nl");
  });
  it("short names and surnames with Dutch particles", () => {
    expect(shortName("Sanne Vermeulen")).toBe("Sanne V.");
    expect(surname("Daan de Groot")).toBe("Groot");
    expect(surname("Fleur de Wit")[0]).toBe("W");
  });
});

describe("visibleCategories", () => {
  const host = HOSTS.find((h) => !h.test)!;
  const test = HOSTS.find((h) => h.test)!;
  const ids = (h: typeof host, l: "beurs" | "alchemist") => visibleCategories(h, l).map((c) => c.id);
  it("shows Specials only at the Alchemist (or to the test account) and Test only to the test account", () => {
    expect(ids(host, "beurs")).toEqual(["players", "vouchers", "clothing", "shop"]);
    expect(ids(host, "alchemist")).toEqual(["players", "vouchers", "clothing", "shop", "specials"]);
    expect(ids(test, "beurs")).toEqual(["players", "vouchers", "clothing", "shop", "specials", "test"]);
  });
});

describe("titleLines", () => {
  it("splits on the first ' - ' only and hides it", async () => {
    const { titleLines } = await import("@/lib/format");
    expect(titleLines("Sweater Black - Embroidery Gold")).toEqual(["Sweater Black", "Embroidery Gold"]);
    expect(titleLines("A - B - C")).toEqual(["A", "B - C"]);
    expect(titleLines("Hat")).toEqual(["Hat", null]);
    expect(titleLines("T-shirt Creme - Embroidery Gold")).toEqual(["T-shirt Creme", "Embroidery Gold"]);
  });
});

describe("login letters: first name and surname (Rik, 2026-12-21)", () => {
  it("first name, surname without particle, and the particle letter", () => {
    expect([...loginLetters("Anouk Bakker")].sort()).toEqual(["A", "B"]);
    expect([...loginLetters("Daan de Groot")].sort()).toEqual(["D", "G"]);
    expect([...loginLetters("Fleur van der Wit")].sort()).toEqual(["F", "V", "W"]);
    expect([...loginLetters("Bas Bakker")]).toEqual(["B"]); // both match: one letter
    expect([...loginLetters("Cher")]).toEqual(["C"]);
    expect([...loginLetters("  ")]).toEqual([]);
  });
  it("a letter lists every host once, rostered today first, then by first name", () => {
    const hosts = [
      { id: "1", name: "Tom Smit" },
      { id: "2", name: "Sanne Vermeulen", today: true },
      { id: "3", name: "Bas Smit" },
      { id: "4", name: "Sara de Vries" },
      { id: "5", name: "Saar Steen" },
    ];
    expect(hostsForLetter(hosts, "S").map((h) => h.name)).toEqual(["Sanne Vermeulen", "Bas Smit", "Saar Steen", "Sara de Vries", "Tom Smit"]);
    expect(hostsForLetter(hosts, "V").map((h) => h.name)).toEqual(["Sanne Vermeulen", "Sara de Vries"]);
    expect(hostsForLetter(hosts, "Q")).toEqual([]);
  });
});
