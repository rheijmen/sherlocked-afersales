import { describe, expect, it } from "vitest";
import { HOSTS } from "@/config/app";
import { buildCatalogue } from "@/lib/catalogue/build";
import { demoStock } from "@/lib/catalogue/demo";
import { createSaleService } from "@/lib/order/service";
import type { Sale } from "@/lib/order/types";
import { readerErrorCode } from "@/lib/payment/reader-errors";
import { SumUpApiError } from "@/lib/sumup/client";

// Rik's EUR 1 test on production (2026-12-15): an empty Solo still looked paired, and SumUp answered
// 422 READER_OFFLINE four times while the host saw "Afrekenen lukt niet".

describe("readerErrorCode", () => {
  it("reads SumUp's error type", () => {
    expect(readerErrorCode(new SumUpApiError(422, "READER_OFFLINE", "The reader is offline", "/readers/x/checkout"))).toBe("reader_offline");
    expect(readerErrorCode(new SumUpApiError(422, "READER_BUSY", "There is a pending checkout for the device.", "/readers/x/checkout"))).toBe("reader_busy");
    expect(readerErrorCode(new Error("SumUp 422 READER_OFFLINE on /x"))).toBe("reader_offline");
    expect(readerErrorCode(new SumUpApiError(500, undefined, undefined, "/x"))).toBeNull();
    expect(readerErrorCode(null)).toBeNull();
  });
});

describe("sale start and the Solo", () => {
  const catalogue = buildCatalogue(demoStock(), { source: "demo" });
  const tote = catalogue.products.find((p) => p.name.startsWith("Tote"))!.variants[0];
  const host = HOSTS.find((h) => !h.test)!;
  function setup(opts: { online: boolean | null; startError?: Error }) {
    const store = new Map<string, Sale>();
    let started = 0;
    const svc = createSaleService({
      freshCatalogue: async () => catalogue,
      payment: {
        name: "demo",
        startCheckout: async () => {
          started++;
          if (opts.startError) throw opts.startError;
          return { checkoutId: "co-1" };
        },
        getResult: async () => ({ status: "pending" }),
        cancel: async () => {},
      },
      orders: { book: async () => ({ orderId: 1, orderNumber: null }), issuedVouchers: async () => [] },
      log: { create: async (s) => void store.set(s.id, structuredClone(s)), update: async (s) => void store.set(s.id, structuredClone(s)), get: async (id) => store.get(id) ?? null, findByClientSaleId: async () => null },
      guests: { emailFor: async () => null },
      bookings: async () => null,
      newId: () => "s1",
      readerOnline: async () => opts.online,
    });
    const start = () => svc.start({ hostId: host.id, location: "beurs", clientSaleId: "c1", lines: [{ itemId: tote.itemId, qty: 1, priceCents: tote.priceCents }], readerId: "rdr_1" });
    return { start, store, started: () => started };
  }

  it("an offline Solo is refused before anything is logged or sent", async () => {
    const t = setup({ online: false });
    expect(await t.start()).toEqual({ ok: false, error: "reader_offline" });
    expect(t.store.size).toBe(0);
    expect(t.started()).toBe(0);
  });

  it("unknown status: the start decides; READER_OFFLINE closes the sale as failed", async () => {
    const t = setup({ online: null, startError: new SumUpApiError(422, "READER_OFFLINE", "offline", "/x") });
    expect(await t.start()).toEqual({ ok: false, error: "reader_offline" });
    expect(t.store.get("s1")).toMatchObject({ status: "failed", lastError: "reader_offline" });
  });

  it("READER_BUSY on start: reader_busy, sale failed", async () => {
    const t = setup({ online: true, startError: new SumUpApiError(422, "READER_BUSY", "pending checkout", "/x") });
    expect(await t.start()).toEqual({ ok: false, error: "reader_busy" });
    expect(t.store.get("s1")!.status).toBe("failed");
  });

  it("any other start error still throws (500), and the sale is not left paying", async () => {
    const t = setup({ online: true, startError: new Error("network") });
    await expect(t.start()).rejects.toThrow("network");
    expect(t.store.get("s1")).toMatchObject({ status: "failed", lastError: "start_failed" });
  });
});
