import { describe, expect, it } from "vitest";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { findVariantBySku } from "@/lib/catalogue/types";
import { parseScanCode, qrPayload } from "@/lib/scan";

describe("care card QR codes", () => {
  it("round-trips the payload", () => {
    expect(qrPayload(238525)).toBe("sherlocked:sku:238525");
    expect(parseScanCode(qrPayload(238525))).toBe(238525);
  });
  it("accepts a bare iSku and sku:<n>, rejects anything else", () => {
    expect(parseScanCode(" 173547 ")).toBe(173547);
    expect(parseScanCode("SKU:42")).toBe(42);
    expect(parseScanCode("https://example.com/x")).toBeNull();
    expect(parseScanCode("sherlocked:sku:abc")).toBeNull();
    expect(parseScanCode("0")).toBeNull();
  });
  it("finds the exact size by iSku in the catalogue", () => {
    const c = buildCatalogue(demoStock(), { source: "demo" });
    const p = c.products.find((x) => x.name === "Premium Sweater")!;
    const m = p.variants.find((v) => v.size === "M")!;
    const hit = findVariantBySku(c, parseScanCode(qrPayload(m.sku))!);
    expect(hit?.product.name).toBe("Premium Sweater");
    expect(hit?.variant.size).toBe("M");
    expect(findVariantBySku(c, 1)).toBeNull();
  });
});
