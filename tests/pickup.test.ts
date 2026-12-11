import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { appendNote, pickupNoteLine, sortPickups, toPickupOrders, type QbPickupOrder } from "@/lib/pickup";

const merch = new Map([[950048, { name: "Hat", size: "Blue" }]]);
const base = { vendorType: "online", total: 25, totalPayed: 25, serviceAt: "2026-12-10T18:00:00", customer: { firstName: "Julia", lastName: "Schneider", emailAddress: "julia@example.com" } };
const line = (iOrderItem: number, quantity = 1, iSku = 950048) => ({ iOrderItem, type: "stockitems", iSku, quantity });
const booking = { iOrderItem: 99, type: "ticketpools", iEvent: 12770, quantity: 4 };
const opts = (o: Partial<Parameters<typeof toPickupOrders>[1]> = {}) => ({ since: "2026-12-01", merch, appOrderIds: new Set<number>(), collected: new Map<number, number>(), ...o });

describe("Pickup: which lines are open", () => {
  it("paid online merch shows, with first name + initial and masked email, no price", () => {
    const r = toPickupOrders([{ iOrder: 1, ...base, orderItems: [line(11, 2), booking] }], opts());
    expect(r).toEqual([{ iOrder: 1, date: "2026-12-10T18:00", shortName: "Julia S.", maskedEmail: expect.not.stringContaining("julia@"), unpaid: false, openCents: 0, lines: [{ iOrderItem: 11, sku: 950048, name: "Hat", size: "Blue", ordered: 2, collected: 0, open: 2 }] }]);
    expect(JSON.stringify(r)).not.toMatch(/price|25/);
  });
  it("open amount is the whole order's total minus totalPayed, in cents (Rik 2026-12-11)", () => {
    const one = (patch: Partial<QbPickupOrder>) => toPickupOrders([{ iOrder: 1, ...base, orderItems: [line(11), booking], ...patch }], opts())[0];
    expect(one({ total: 125, totalPayed: 100 })).toMatchObject({ unpaid: true, openCents: 2500 });
    expect(one({ total: 160, totalPayed: 122.5 })).toMatchObject({ unpaid: true, openCents: 3750 });
    expect(one({ total: 0.3, totalPayed: 0.1 })).toMatchObject({ openCents: 20 }); // no float drift
    expect(one({ total: 50, totalPayed: 60 })).toMatchObject({ unpaid: false, openCents: 0 });
    expect(one({ total: undefined, totalPayed: undefined })).toMatchObject({ unpaid: true, openCents: null });
  });
  it.each<[string, Partial<QbPickupOrder>, ReturnType<typeof opts>?]>([
    ["cancelled", { cancelled: true }],
    ["status 8", { status: 8 }],
    ["host-app order in OS", {}, opts({ appOrderIds: new Set([1]) })],
    ["host-app note", { internalInfo: "host-app sale=s1 host=x" }],
    ["before PICKUP_SINCE", { serviceAt: "2026-11-30T10:00:00" }],
    ["shop-only order without a booking (like test order 11906599)", { orderItems: [{ iOrderItem: 11, type: "stockitems", iSku: 950048, quantity: 1 }] }],
  ])("%s -> hidden", (_n, patch, o) => {
    expect(toPickupOrders([{ iOrder: 1, ...base, orderItems: [line(11), booking], ...patch }], o ?? opts())).toEqual([]);
  });
  it("items staff added to a booking count too; unpaid ones are flagged (Rik, 2026-12-10)", () => {
    const r = toPickupOrders([{ iOrder: 1, ...base, vendorType: "onsite", totalPayed: 0, orderItems: [line(11), booking] }], opts());
    expect(r.map((x) => [x.iOrder, x.unpaid])).toEqual([[1, true]]);
    expect(toPickupOrders([{ iOrder: 1, ...base, vendorType: "onsite", orderItems: [line(11), booking] }], opts())[0].unpaid).toBe(false);
  });
  it("gift cards and booking lines are not pickup items; collected quantity is subtracted", () => {
    const r = toPickupOrders([{ iOrder: 1, ...base, orderItems: [line(11, 3), line(12, 1, 123456), booking] }], opts({ collected: new Map([[11, 2]]) }));
    expect(r[0].lines.map((l) => [l.iOrderItem, l.open])).toEqual([[11, 1]]);
    expect(toPickupOrders([{ iOrder: 1, ...base, orderItems: [line(11, 2), booking] }], opts({ collected: new Map([[11, 2]]) }))).toEqual([]);
  });
  it("sort: today, then overdue newest first, then upcoming", () => {
    const o = (iOrder: number, date: string) => ({ iOrder, date, shortName: "", maskedEmail: "", unpaid: false, openCents: 0, lines: [] });
    expect(sortPickups([o(1, "2026-12-12T10:00"), o(2, "2026-12-01T10:00"), o(3, "2026-12-10T19:00"), o(4, "2026-12-05T10:00")], "2026-12-10").map((x) => x.iOrder)).toEqual([3, 4, 2, 1]);
  });
  it("note: decode Quinbook's HTML, append one line, keep the staff note", () => {
    const l = pickupNoteLine("10-12-2026 14:32", [{ qty: 2, name: "Sweater", size: "M" }], "Rik H.");
    expect(appendNote("Gast&#39;s cadeau &amp; kaart", l)).toBe("Gast's cadeau & kaart\n[Pickup 10-12-2026 14:32] 2x Sweater · M collected by Rik H.");
    expect(appendNote("", l)).toBe(l);
  });
});

describe("Pickup routes", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });
  const get = async (headers: Record<string, string> = {}) => (await import("@/app/api/pickup/route")).GET(new Request("https://x/api/pickup", { headers }));
  it("off by default", async () => {
    vi.stubEnv("PICKUP_ENABLED", "");
    expect((await get()).status).toBe(503);
  });
  it("live with the gate off: locked, live without proxy mark: 401", async () => {
    vi.stubEnv("PICKUP_ENABLED", "1");
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("DEVICE_GATE", "off");
    expect((await get({ "x-aftersales-access": "ip" })).status).toBe(503);
    vi.stubEnv("DEVICE_GATE", "on");
    expect((await get()).status).toBe(401);
  });
  it("demo: list, collect one, list again; a second collect of the same is refused", async () => {
    vi.stubEnv("PICKUP_ENABLED", "1");
    vi.stubEnv("DATA_MODE", "demo");
    const list = await (await get()).json();
    expect(list.orders.length).toBe(4);
    const first = list.orders[0];
    const { POST } = await import("@/app/api/pickup/collect/route");
    const body = (collectId: string) => JSON.stringify({ collectId, iOrder: first.iOrder, hostId: "test", lines: first.lines.map((l: { iOrderItem: number; open: number }) => ({ iOrderItem: l.iOrderItem, qty: l.open })) });
    const r1 = await POST(new Request("https://x", { method: "POST", body: body("11111111-1111-1111-1111-111111111111") }));
    expect(r1.status).toBe(200);
    const after = await (await get()).json();
    expect(after.orders.some((o: { iOrder: number }) => o.iOrder === first.iOrder)).toBe(false);
    const r2 = await POST(new Request("https://x", { method: "POST", body: body("22222222-2222-2222-2222-222222222222") }));
    expect(r2.status).toBe(409);
  });
  it("live without the OS table: collect refuses with pickup_store_missing", async () => {
    vi.stubEnv("PICKUP_ENABLED", "1");
    vi.stubEnv("DATA_MODE", "live");
    vi.stubEnv("DEVICE_GATE", "on");
    vi.stubEnv("OS_SALES_LOG_ENABLED", "");
    vi.stubEnv("QUINBOOK_CLIENT_ID", "x");
    vi.stubEnv("QUINBOOK_CLIENT_SECRET", "y");
    const { collect } = await import("@/lib/pickup-server");
    expect(await collect({ collectId: "c", iOrder: 1, lines: [{ iOrderItem: 1, qty: 1 }], hostId: "test", hostName: "T", device: null })).toEqual({ ok: false, error: "pickup_store_missing", status: 503 });
  });
  it("demo: a simulated cart payment marks the order paid (card turns to Betaald); refused outside demo", async () => {
    vi.stubEnv("PICKUP_ENABLED", "1");
    vi.stubEnv("DATA_MODE", "demo");
    const { POST } = await import("@/app/api/pickup/demo-paid/route");
    expect((await POST(new Request("https://x", { method: "POST", body: JSON.stringify({ iOrders: [900004] }) }))).status).toBe(200);
    const list = await (await get()).json();
    expect(list.orders.find((o: { iOrder: number }) => o.iOrder === 900004)).toMatchObject({ unpaid: false, openCents: 0 });
    vi.stubEnv("DATA_MODE", "live");
    expect((await POST(new Request("https://x", { method: "POST", headers: { "x-aftersales-access": "ip" }, body: JSON.stringify({ iOrders: [1] }) }))).status).not.toBe(200);
  });
});
