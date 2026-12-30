import { describe, expect, it } from "vitest";
import { enrolView, gateInfoFrom, mergeGateInfo } from "@/lib/gate-refusal";

// Bug 2026-12-10: production showed "Connect this iPad" with a code field while no codes exist.
describe("gate refusal -> blocked screen", () => {
  it("reads 401 and the 503 (list unavailable) the same way from any route", () => {
    expect(gateInfoFrom(401, { error: "device_not_enrolled", reason: "ip_not_allowed", ip: "198.51.100.7", adminRoute: false })).toEqual({ reason: "ip_not_allowed", ip: "198.51.100.7", adminRoute: false });
    expect(gateInfoFrom(503, { error: "device_gate_misconfigured", reason: "list_unavailable", ip: "198.51.100.7", adminRoute: false })).toEqual({ reason: "list_unavailable", ip: "198.51.100.7", adminRoute: false });
    // An older server's bare 503 body: still the blocked screen, no code route.
    expect(gateInfoFrom(503, { error: "device_gate_misconfigured" })).toEqual({ reason: "list_unavailable", ip: null, adminRoute: false });
    expect(gateInfoFrom(503, { error: "live_misconfigured" })).toBeNull();
    expect(gateInfoFrom(500, {})).toBeNull();
    expect(gateInfoFrom(401, null)).toEqual({ reason: undefined, ip: null, adminRoute: false });
  });

  it("never shows a code field unless the server says adminRoute true", () => {
    expect(enrolView(undefined)).toMatchObject({ title: "No access from here | Geen toegang vanaf hier", showCode: false, showIp: false });
    expect(enrolView({ reason: "ip_not_allowed", ip: "1.2.3.4", adminRoute: false }).showCode).toBe(false);
    expect(enrolView({ reason: "ip_not_allowed", ip: "1.2.3.4" }).showCode).toBe(false);
    expect(enrolView({ reason: "no_code" }).showCode).toBe(false);
    expect(enrolView({ reason: "list_unavailable", ip: "1.2.3.4", adminRoute: false })).toMatchObject({ showCode: false, showIp: true, retry: true });
    expect(enrolView({ reason: "list_unavailable" }).lines.join(" ")).toMatch(/niet te lezen/);
  });

  it("offers the code only on the real code route", () => {
    expect(enrolView({ reason: "no_code", adminRoute: true })).toMatchObject({ title: "Connect this iPad | Koppel deze iPad", showCode: true, showIp: false });
    expect(enrolView({ reason: "ip_not_allowed", ip: "1.2.3.4", adminRoute: true })).toMatchObject({ showCode: true, showIp: true });
  });

  it("keeps the address from whichever refusal has it", () => {
    expect(mergeGateInfo({ reason: "ip_not_allowed", adminRoute: false }, { reason: "ip_not_allowed", ip: "1.2.3.4", adminRoute: false })?.ip).toBe("1.2.3.4");
    expect(mergeGateInfo(null, { reason: "list_unavailable", ip: "1.2.3.4" })?.reason).toBe("list_unavailable");
    expect(mergeGateInfo(undefined, undefined)).toBeNull();
  });
  it("both blocked variants offer retry and the Refresh link (Rik 2026-12-11); the real code route does not", () => {
    expect(enrolView({ reason: "ip_not_allowed", ip: "1.2.3.4", adminRoute: false }).retry).toBe(true);
    expect(enrolView({ reason: "list_unavailable", ip: "1.2.3.4", adminRoute: false }).retry).toBe(true);
    expect(enrolView({ reason: "no_code", adminRoute: true }).retry).toBe(false);
  });
});

describe("gate refusal without ip/adminRoute (security review 2026-12-15)", () => {
  it("ip_not_allowed: no code field, no address line", () => {
    const info = gateInfoFrom(401, { error: "device_not_enrolled", reason: "ip_not_allowed" });
    expect(info).toEqual({ reason: "ip_not_allowed", ip: null, adminRoute: false });
    expect(enrolView(info)).toMatchObject({ showCode: false, showIp: false, retry: true });
  });
  it("no_code: the code field (codes exist, no whitelist)", () => {
    const info = gateInfoFrom(401, { error: "device_not_enrolled", reason: "no_code" });
    expect(enrolView(info)).toMatchObject({ title: "Connect this iPad | Koppel deze iPad", showCode: true });
  });
  it("list_unavailable: retry, no address line", () => {
    expect(enrolView(gateInfoFrom(503, { error: "device_gate_misconfigured", reason: "list_unavailable" }))).toMatchObject({ showCode: false, showIp: false, retry: true });
  });
});
