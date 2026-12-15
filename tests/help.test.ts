import { describe, expect, it } from "vitest";
import { commissionLines, commissionText, linkPhones, paidCommission, parseOnCall } from "@/lib/help";

describe("commission per category (OS aftersales_commission_rules)", () => {
  const rows = [
    { category_id: "vouchers", type: "amount", value: 1000, valid_from: "2026-12-01" },
    { category_id: "vouchers", type: "amount", value: 1250, valid_from: "2027-01-01" }, // future: not yet
    { category_id: "clothing", type: "amount", value: 0, valid_from: "2026-12-01" },
    { category_id: "shop", type: "percent", value: 500, basis: "gross", valid_from: new Date("2026-12-01T00:00:00Z") },
    { category_id: "shop", type: "amount", value: 0, valid_from: "2026-11-01" }, // older
    { category_id: "specials", type: "percent", value: 250, basis: "net", valid_from: "2026-12-10" },
  ];
  const lines = commissionLines(rows, "2026-12-15");
  const text = (c: string, lang: "nl" | "en" = "nl") => commissionText(lines.find((l) => l.category === c)!, lang);

  it("takes the latest rule that is already valid", () => {
    expect(text("vouchers")).toBe("€ 10 per stuk");
    expect(text("vouchers", "en")).toBe("€ 10 per item");
  });
  it("a value of 0 or no rule is no commission", () => {
    expect(text("clothing")).toBe("geen");
    expect(text("players")).toBe("geen");
    expect(text("free_amount", "en")).toBe("none");
  });
  it("percentages with their VAT basis", () => {
    expect(text("shop")).toBe("5% van de prijs incl. btw");
    expect(text("specials")).toBe("2,5% van de prijs excl. btw");
    expect(text("specials", "en")).toBe("2.5% of the price excl. VAT");
  });
  it("cents are kept when not whole euros", () => {
    expect(commissionText({ category: "vouchers", rule: { type: "amount", cents: 750 } }, "nl")).toBe("€ 7,50 per stuk");
  });
  it("all six categories, always", () => {
    expect(commissionLines([], "2026-12-15").map((l) => l.category)).toEqual(["players", "vouchers", "clothing", "shop", "specials", "free_amount"]);
  });
});

describe("On Call (OS app_settings 'cockpit_on_call')", () => {
  it("text and filled captains; never updatedBy", () => {
    const r = parseOnCall({ text: "Rik 06 1234 5678\nNa 22:00 Sanne", captains: { vault: "Sanne", architect: " ", alchemist: "Joris", "brain-fog": "" }, updatedAt: "x", updatedBy: "someone@example.com", cockpitVersion: 3 });
    expect(r).toEqual({ text: "Rik 06 1234 5678\nNa 22:00 Sanne", captains: [{ room: "vault", name: "Sanne" }, { room: "alchemist", name: "Joris" }] });
    expect(JSON.stringify(r)).not.toContain("example.com");
  });
  it("accepts a JSON string; nothing to show is null", () => {
    expect(parseOnCall(JSON.stringify({ text: "Bel Rik" }))?.text).toBe("Bel Rik");
    expect(parseOnCall(null)).toBeNull();
    expect(parseOnCall({ text: "  ", captains: {} })).toBeNull();
    expect(parseOnCall("not json")).toBeNull();
  });
});

describe("phone numbers as tel: links", () => {
  it("finds Dutch and international numbers, keeps the rest", () => {
    const parts = linkPhones("Rik 06 1234 5678\nAlchemist: +31 20 123 4567, om 22:00");
    expect(parts.filter((p) => p.kind === "tel").map((p) => p.href)).toEqual(["tel:0612345678", "tel:+31201234567"]);
    expect(parts.map((p) => p.value).join("")).toBe("Rik 06 1234 5678\nAlchemist: +31 20 123 4567, om 22:00");
  });
  it("leaves times and short numbers alone", () => {
    expect(linkPhones("Na 22:00 tot 23:30, kamer 12").every((p) => p.kind === "text")).toBe(true);
  });
});

describe("Help shows only what is paid out (Rik, 2026-12-15)", () => {
  it("today's rules give one line: Vouchers € 10", () => {
    const rows = ["vouchers:1000", "clothing:0", "shop:0", "specials:0"].map((x) => ({ category_id: x.split(":")[0], type: "amount", value: Number(x.split(":")[1]), valid_from: "2026-12-01" }));
    const paid = paidCommission(commissionLines(rows, "2026-12-15"));
    expect(paid.map((l) => [l.category, commissionText(l, "en")])).toEqual([["vouchers", "€ 10 per item"]]);
  });
  it("a future rule above zero shows up by itself", () => {
    const rows = [{ category_id: "clothing", type: "amount", value: 200, valid_from: "2027-01-01" }];
    expect(paidCommission(commissionLines(rows, "2026-12-31"))).toEqual([]);
    expect(paidCommission(commissionLines(rows, "2027-01-01")).map((l) => l.category)).toEqual(["clothing"]);
  });
});
