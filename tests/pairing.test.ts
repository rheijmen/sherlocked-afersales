import { describe, expect, it } from "vitest";
import { SumUpApiError } from "@/lib/sumup/client";
import { checkoutOpen, pair, pairErrorOf, pairInputProblem, unpair } from "@/lib/sumup/pairing";

// Solo management in Settings > Solo (Rik, 2026-12-15). SumUp is never called here: all mocked.

describe("pairing input", () => {
  it("8-9 letters/digits as on the Solo, case kept; a name up to 40", () => {
    expect(pairInputProblem("4WLFDSBF", "Alchemist")).toBeNull();
    expect(pairInputProblem("ab12CD34e", "Vault-Architect")).toBeNull();
    for (const c of ["", "1234567", "1234567890", "4WLF-DSBF", 12345678]) expect(pairInputProblem(c, "x")).toBe("bad_code");
    expect(pairInputProblem("4WLFDSBF", " ")).toBe("bad_name");
    expect(pairInputProblem("4WLFDSBF", "x".repeat(41))).toBe("bad_name");
  });
});

describe("pair", () => {
  it("sends the code exactly as typed (trimmed) and the name", async () => {
    const sent: string[][] = [];
    const r = await pair(" ab12CD34 ", " Alchemist ", { createReader: async (c, n) => (sent.push([c, n]), { id: "rdr_X", name: n, status: "paired" }) });
    expect(sent).toEqual([["ab12CD34", "Alchemist"]]);
    expect(r).toEqual({ ok: true, reader: { id: "rdr_X", name: "Alchemist" } });
  });
  it("SumUp's 404 is a wrong or expired code (or a Solo not in API connect mode)", async () => {
    const r = await pair("4WLFDSBF", "Alchemist", { createReader: async () => { throw new SumUpApiError(404, "NOT_FOUND", "no pending reader", "/readers"); } });
    expect(r).toEqual({ ok: false, error: "code_unknown" });
  });
  it("other refusals and network errors", () => {
    expect(pairErrorOf(new SumUpApiError(422, "INVALID", undefined, "/readers"))).toBe("refused");
    expect(pairErrorOf(new SumUpApiError(500, undefined, undefined, "/readers"))).toBe("unreachable");
    expect(pairErrorOf(new Error("fetch failed"))).toBe("unreachable");
  });
  it("never calls SumUp with bad input", async () => {
    let called = false;
    expect(await pair("short", "x", { createReader: async () => ((called = true), { id: "", name: "", status: "" }) })).toEqual({ ok: false, error: "bad_code" });
    expect(called).toBe(false);
  });
});

describe("unpair", () => {
  it("refused while the Solo shows a payment", async () => {
    let deleted = false;
    for (const s of ["WAITING_FOR_CARD", "WAITING_FOR_PIN", "WAITING_FOR_SIGNATURE", "SELECTING_TIP"]) {
      expect(await unpair("rdr_X", { readerState: async () => s, deleteReader: async () => void (deleted = true) })).toEqual({ ok: false, error: "checkout_open" });
    }
    expect(deleted).toBe(false);
  });
  it("idle, offline or unknown: deleted", async () => {
    for (const s of ["IDLE", null]) expect(await unpair("rdr_X", { readerState: async () => s, deleteReader: async () => {} })).toEqual({ ok: true });
  });
  it("404 from SumUp: not found", async () => {
    expect(await unpair("rdr_X", { readerState: async () => null, deleteReader: async () => { throw new SumUpApiError(404, undefined, undefined, "/readers/x"); } })).toEqual({ ok: false, error: "not_found" });
  });
  it("checkoutOpen", () => {
    expect(checkoutOpen("IDLE")).toBe(false);
    expect(checkoutOpen(undefined)).toBe(false);
    expect(checkoutOpen("WAITING_FOR_CARD")).toBe(true);
  });
});
