import { describe, expect, it } from "vitest";
import { eur, eurShort, maskEmail, shortName } from "@/lib/format";
import { surname, visibleCategories, HOSTS } from "@/config/app";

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
    expect(ids(host, "beurs")).toEqual(["vouchers", "players", "clothing", "shop"]);
    expect(ids(host, "alchemist")).toEqual(["vouchers", "players", "clothing", "shop", "specials"]);
    expect(ids(test, "beurs")).toEqual(["vouchers", "players", "clothing", "shop", "specials", "test"]);
  });
});
