// Unit tests for src/lib/sumup against a fake SumUp API (no network, no money). Run: npm test
/* eslint-disable @typescript-eslint/no-explicit-any */

import { test } from "vitest";
import assert from "node:assert/strict";
import { SumUpClient, PaymentService, InMemoryPaymentStore, ReaderAdmin, toMinorUnits, assertChargeable, buildReturnUrl } from "@/lib/sumup";

const MERCHANT = "MTEST123";
const READER = "rdr_TEST";
const SECRET = "x".repeat(40);

/** Fake SumUp: scripted outcome per created checkout. */
function fakeSumUp(script: string[]) {
  const st: any = { script: [...script], checkouts: [] as any[], tx: new Map<string, any>(), calls: [] as any[], terminated: 0, settings: { enabled: false } };
  let n = 0;
  const json = (status: number, body?: unknown) => new Response(body === undefined ? "" : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  const fetch = (async (url: string, init: any = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = init.body ? JSON.parse(init.body) : undefined;
    st.calls.push({ method, path: u.pathname, body, auth: init.headers?.Authorization });
    const p = u.pathname;
    if (method === "POST" && p.endsWith(`/readers/${READER}/checkout`)) {
      const next = st.script.shift() ?? "pending";
      if (next === "busy") return json(422, { errors: { type: "READER_BUSY", detail: "There is a pending checkout for the device." } });
      if (next === "offline") return json(422, { errors: { type: "READER_OFFLINE", detail: "The device is offline." } });
      if (next === "badkey") return json(400, { errors: { type: "INVALID_AFFILIATE_KEY", detail: "Invalid affiliate key." } });
      n++;
      const co: any = { checkout_id: `co-${n}`, client_transaction_id: `ctid-${n}`, body, status: "pending" };
      st.checkouts.push(co);
      const amount = (next === "mismatch" ? body.total_amount.value + 1 : body.total_amount.value) / 100;
      const base = { id: `tx-${n}`, transaction_code: `TCODE${n}`, amount, currency: "EUR", client_transaction_id: co.client_transaction_id, foreign_transaction_id: body.affiliate?.foreign_transaction_id };
      if (next === "success" || next === "mismatch") { st.tx.set(co.client_transaction_id, { ...base, status: "SUCCESSFUL" }); co.status = "successful"; }
      if (next === "decline") { st.tx.set(co.client_transaction_id, { ...base, status: "FAILED" }); co.status = "failed"; }
      if (next === "apifailed") { st.tx.set(co.client_transaction_id, { ...base, status: "FAILED" }); co.status = "failed"; }
      co.base = base;
      return json(201, { data: { checkout_id: co.checkout_id, client_transaction_id: co.client_transaction_id } });
    }
    if (method === "GET" && p.includes(`/readers/${READER}/checkout/`)) {
      const co = st.checkouts.find((c: any) => p.endsWith(c.checkout_id));
      return co ? json(200, { data: { checkout_id: co.checkout_id, client_transaction_id: co.client_transaction_id, status: co.status } }) : json(404, { errors: { detail: "Not Found" } });
    }
    if (method === "POST" && p.endsWith(`/readers/${READER}/terminate`)) {
      st.terminated++;
      const co = st.checkouts.at(-1);
      if (co && co.status === "pending" && !st.ignoreTerminate) { co.status = "failed"; st.tx.set(co.client_transaction_id, { ...co.base, status: "FAILED" }); }
      return json(202);
    }
    if (method === "GET" && p.endsWith(`/merchants/${MERCHANT}/transactions`)) {
      const ctid = u.searchParams.get("client_transaction_id");
      const fid = u.searchParams.get("foreign_transaction_id");
      const t = ctid ? st.tx.get(ctid) : [...st.tx.values()].find((x) => x.foreign_transaction_id === fid);
      return t ? json(200, t) : json(404, { errors: { detail: "Not Found" } });
    }
    if (p.endsWith(`/readers/${READER}/settings`)) {
      if (method === "PATCH") { Object.assign(st.settings, body.menu_lock); return json(200, { data: { menu_lock: body.menu_lock } }); }
      return json(200, { data: { menu_lock: { enabled: st.settings.enabled, passcode: st.settings.passcode } } });
    }
    if (method === "DELETE" && p.endsWith(`/readers/${READER}`)) { st.deleted = true; return json(200, {}); }
    return json(404, { errors: { detail: `fake: no route ${method} ${p}` } });
  }) as unknown as typeof globalThis.fetch;
  st.createCalls = () => st.calls.filter((c: any) => c.method === "POST" && c.path.endsWith("/checkout"));
  return { fetch, st };
}

function setup(script: string[], cfg: any = {}) {
  const { fetch, st } = fakeSumUp(script);
  let now = Date.parse("2026-12-08T12:00:00Z");
  const clock = { tick: (ms: number) => (now += ms) };
  const client = new SumUpClient({ merchantCode: MERCHANT, fetch });
  const store = new InMemoryPaymentStore();
  const logs: any[] = [];
  const svc = new PaymentService({
    client, store,
    affiliate: { appId: "nl.sherlocked.test", key: "AFFILIATE-SECRET" },
    maxAmountMinor: 100,
    now: () => new Date(now),
    log: (e: string, d: any) => logs.push({ e, d }),
    ...cfg,
  });
  return { svc, st, store, clock, logs, client };
}

const sale = (id = "S1") => ({ saleId: id, hostId: "host-7", readerId: READER, amountMinor: 100, description: "TEST-VOUCHER" });

test("amount helpers: decimal parsing and guards", () => {
  assert.equal(toMinorUnits("106.25"), 10625);
  assert.equal(toMinorUnits("85"), 8500);
  assert.equal(toMinorUnits("1,5"), 150);
  assert.equal(toMinorUnits(212.5), 21250);
  assert.throws(() => toMinorUnits("1.234"), /Invalid amount/);
  assert.throws(() => assertChargeable(85, 100000), (e: any) => e.code === "BELOW_MINIMUM");
  assert.throws(() => assertChargeable(101, 100), (e: any) => e.code === "ABOVE_MAXIMUM");
  assert.doesNotThrow(() => assertChargeable(100, 100));
});

test("success on first attempt; checkout body carries host/sale tags; fulfilment claimed once", async () => {
  const { svc, st } = setup(["success"]);
  const v1 = await svc.startPayment(sale());
  assert.equal(v1.status, "waiting");
  assert.equal(v1.messageCode, "TAP_CARD");
  const body = st.createCalls()[0].body;
  assert.deepEqual(body.total_amount, { currency: "EUR", minor_unit: 2, value: 100 });
  assert.equal(body.affiliate.tags.host_id, "host-7");
  assert.equal(body.affiliate.tags.sale_id, "S1");
  assert.match(body.affiliate.foreign_transaction_id, /^S1\.[0-9a-f-]{8}\.1$/);
  assert.equal(body.return_url, undefined, "no webhook configured -> no return_url");
  assert.equal(body.tip_rates, undefined, "no tip prompt by default");
  const v2 = await svc.advance(v1.id);
  assert.equal(v2.status, "paid");
  assert.equal(v2.transactionCode, "TCODE1");
  const c1 = (await svc.claimFulfilment(v1.id))!;
  assert.equal(c1.transactionCode, "TCODE1");
  assert.equal(c1.hostId, "host-7");
  assert.equal(await svc.claimFulfilment(v1.id), null, "second claim must fail");
  await svc.markFulfilled(v1.id, c1.claimToken, "QB-11895121");
  await assert.rejects(svc.markFulfilled(v1.id, "wrong", "x"), (e: any) => e.code === "BAD_CLAIM");
});

test("decline, decline, success -> paid on attempt 3 with unique foreign ids", async () => {
  const { svc, st } = setup(["decline", "decline", "success"]);
  const v = await svc.startPayment(sale());
  const r1 = await svc.advance(v.id); // attempt 1 declined -> attempt 2 sent
  assert.equal(r1.attempt, 2);
  assert.equal(r1.status, "waiting");
  const r2 = await svc.advance(v.id); // attempt 2 declined -> attempt 3 sent
  assert.equal(r2.attempt, 3);
  const r3 = await svc.advance(v.id);
  assert.equal(r3.status, "paid");
  const ids = st.createCalls().map((c: any) => c.body.affiliate.foreign_transaction_id);
  assert.equal(new Set(ids).size, 3);
});

test("three declines -> failed, never a 4th attempt", async () => {
  const { svc, st } = setup(["decline", "decline", "decline", "success"]);
  const v = await svc.startPayment(sale());
  for (let i = 0; i < 6; i++) await svc.advance(v.id);
  const end = await svc.getView(v.id);
  assert.equal(end.status, "failed");
  assert.equal(end.messageCode, "DECLINED_FINAL");
  assert.equal(st.createCalls().length, 3);
  assert.equal(await svc.claimFulfilment(v.id), null);
});

test("double tap on Pay returns the same session, one checkout", async () => {
  const { svc, st } = setup(["pending"]);
  const a = await svc.startPayment(sale());
  const b = await svc.startPayment(sale());
  assert.equal(a.id, b.id);
  assert.equal(st.createCalls().length, 1);
});

test("paid sale cannot be charged again", async () => {
  const { svc } = setup(["success"]);
  const v = await svc.startPayment(sale());
  await svc.advance(v.id);
  await assert.rejects(svc.startPayment(sale()), (e: any) => e.code === "ALREADY_PAID");
});

test("host cancel terminates the reader and does not retry", async () => {
  const { svc, st } = setup(["pending", "success"]);
  const v = await svc.startPayment(sale());
  const c = await svc.cancel(v.id);
  assert.equal(st.terminated, 1);
  assert.equal(c.status, "cancelled");
  assert.equal(st.createCalls().length, 1);
});

test("READER_BUSY queues the attempt and sends it on the next advance (not counted as an attempt)", async () => {
  const { svc, st } = setup(["busy", "success"]);
  const v = await svc.startPayment(sale());
  assert.equal(v.status, "sending");
  const v2 = await svc.advance(v.id);
  assert.equal(v2.status, "waiting");
  assert.equal(v2.attempt, 1);
  assert.equal((await svc.advance(v.id)).status, "paid");
  assert.equal(st.createCalls().length, 2);
});

test("reader offline for longer than the send window -> failed READER_OFFLINE", async () => {
  const { svc, clock } = setup(["offline", "offline", "offline"]);
  const v = await svc.startPayment(sale());
  assert.equal(v.messageCode, "READER_OFFLINE");
  clock.tick(80_000);
  const end = await svc.advance(v.id);
  assert.equal(end.status, "failed");
  assert.equal(end.messageCode, "READER_OFFLINE");
});

test("invalid affiliate key -> failed SETUP_ERROR, no retry", async () => {
  const { svc, st } = setup(["badkey", "success"]);
  const v = await svc.startPayment(sale());
  assert.equal(v.status, "failed");
  assert.equal(v.messageCode, "SETUP_ERROR");
  await svc.advance(v.id);
  assert.equal(st.createCalls().length, 1);
});

test("no result: terminate after timeout, then unknown; next payment for the sale is blocked", async () => {
  const { svc, st, clock } = setup(["pending"]);
  st.ignoreTerminate = true;
  const v = await svc.startPayment(sale());
  clock.tick(181_000);
  await svc.advance(v.id);
  assert.equal(st.terminated, 1);
  clock.tick(31_000);
  const end = await svc.advance(v.id);
  assert.equal(end.status, "unknown");
  assert.equal(end.messageCode, "CHECK_READER");
  await assert.rejects(svc.startPayment(sale()), (e: any) => e.code === "UNRESOLVED_PREVIOUS_PAYMENT");
  const again = await svc.startPayment({ ...sale(), overrideUnknown: true });
  assert.notEqual(again.id, v.id);
});

test("amount mismatch on the verified transaction is never treated as paid", async () => {
  const { svc } = setup(["mismatch"]);
  const v = await svc.startPayment(sale());
  const end = await svc.advance(v.id);
  assert.notEqual(end.status, "paid");
  assert.equal(end.messageCode, "CHECK_READER");
});

test("concurrent advance() calls send each attempt only once", async () => {
  const { svc, st } = setup(["decline", "decline", "success"]);
  const v = await svc.startPayment(sale());
  for (let round = 0; round < 4; round++) await Promise.all(Array.from({ length: 6 }, () => svc.advance(v.id)));
  const end = await svc.getView(v.id);
  assert.equal(end.status, "paid");
  assert.equal(st.createCalls().length, 3);
});

test("webhook: token, merchant check, and API verification over the body", async () => {
  const base = "https://preview.example.com/api/sumup/webhook";
  const { svc, st } = setup(["apifailed", "success"], { webhook: { baseUrl: base, secret: SECRET } });
  const v = await svc.startPayment(sale());
  const rurl = st.createCalls()[0].body.return_url;
  assert.ok(rurl.startsWith(base + "?"));
  const ev = (status: string, ctid = "ctid-1", merchant = MERCHANT) =>
    JSON.stringify({ id: "e1", event_type: "solo.transaction.updated", timestamp: "2026-12-08T12:00:05Z", payload: { client_transaction_id: ctid, merchant_code: merchant, status } });

  assert.equal((await svc.handleWebhook(base + "?s=x&a=1&t=deadbeef", ev("successful"))).httpStatus, 401);
  assert.equal((await svc.handleWebhook(rurl, ev("successful", "ctid-1", "MOTHER"))).httpStatus, 403);
  assert.equal((await svc.handleWebhook(rurl, "not json")).httpStatus, 400);

  // Body claims success, API says FAILED: must not be paid; attempt 2 goes out.
  const r = await svc.handleWebhook(rurl, ev("successful"));
  assert.equal(r.httpStatus, 200);
  const mid = await svc.getView(v.id);
  assert.equal(mid.status, "waiting");
  assert.equal(mid.attempt, 2);

  const rurl2 = st.createCalls()[1].body.return_url;
  assert.notEqual(rurl2, rurl, "return_url token differs per attempt");
  await svc.handleWebhook(rurl2, ev("successful", "ctid-2"));
  assert.equal((await svc.getView(v.id)).status, "paid");
  // Duplicate delivery (SumUp retries): harmless.
  assert.equal((await svc.handleWebhook(rurl2, ev("successful", "ctid-2"))).httpStatus, 200);
  assert.equal(st.createCalls().length, 2);
});

test("secrets: affiliate key only in the checkout body, never in logs; no Authorization header without apiKey", async () => {
  const { svc, st, logs } = setup(["success"]);
  await svc.startPayment(sale());
  assert.ok(!JSON.stringify(logs).includes("AFFILIATE-SECRET"));
  assert.ok(st.calls.every((c: any) => c.auth === undefined));
});

test("buildReturnUrl refuses http and short secrets", async () => {
  await assert.rejects(buildReturnUrl("http://x.test/w", SECRET, "s", 1), /HTTPS/);
  await assert.rejects(buildReturnUrl("https://x.test/w", "short", "s", 1), /32/);
});

test("ReaderAdmin: passcode validation, menu lock, unpair unlocks before delete", async () => {
  const { client, st } = setup([]);
  const admin = new ReaderAdmin(client);
  await assert.rejects(admin.lockMenu(READER, "12a4"), /4 digits/);
  await admin.lockMenu(READER, "4821");
  assert.equal(await admin.isMenuLocked(READER), true);
  const r = await admin.unpairReader(READER);
  assert.equal(r.menuUnlocked, true);
  const order = st.calls.filter((c: any) => c.method === "PATCH" || c.method === "DELETE").map((c: any) => c.method + (c.body?.menu_lock?.enabled === false ? ":unlock" : ""));
  assert.deepEqual(order, ["PATCH", "PATCH:unlock", "DELETE"]);
  await assert.rejects(admin.pairReader("abc", "x"), /8-9/);
});
