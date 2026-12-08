# src/lib/sumup: SumUp Solo payments for the host app

Server-side TypeScript, no dependencies, framework-agnostic (Web `fetch` and Web Crypto only, so it runs on Node and Edge runtimes). Built for the Next.js app on Vercel. Design and evidence: `docs/streams/sumup.md`, section "Phase 1: checkout lifecycle".

Never import this from a client component: it handles the SumUp API key and the Affiliate Key.

## Files

| File | What |
|---|---|
| `client.ts` | Thin REST client: reader checkout, get checkout, terminate, reader status, transactions lookup, pair/unpair, menu lock |
| `payment-service.ts` | State machine: start, advance (poll), webhook, cancel, auto re-send after decline (max 3 attempts), fulfil-once |
| `webhook.ts` | `solo.transaction.updated` parsing and our own HMAC token in `return_url` |
| `reader-admin.ts` | Pairing, unpairing, menu lock (admin only) |
| `store.ts` | `PaymentStore` interface + in-memory store (tests/dev only) |
| `amount.ts` | Minor-unit parsing, EUR 1.00 minimum, safety cap |
| `env.ts` | `createSumUpFromEnv()` from env vars (names listed in the file) |

## Wiring in Next.js (App Router)

```ts
// app/api/pay/route.ts  (host taps Pay)
import { createSumUpFromEnv } from "@/lib/sumup";
import { store } from "@/lib/db/payment-store"; // a PaymentStore on Postgres/KV, NOT the in-memory one
const { payments } = createSumUpFromEnv(store);

export async function POST(req: Request) {
  const { saleId, hostId, amountMinor, description } = await req.json(); // validate + take amount from the Quinbook item server-side
  const view = await payments.startPayment({ saleId, hostId, readerId: process.env.SUMUP_READER_ID!, amountMinor, description });
  return Response.json(view);
}

// app/api/pay/[id]/route.ts  (browser polls every ~2 s while the payment screen is open)
export async function GET(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const view = await payments.advance(id);
  if (view.status === "paid") {
    const claim = await payments.claimFulfilment(id); // null if already claimed by the webhook or another poll
    if (claim) {
      const order = await bookQuinbookOrder({ saleId: claim.saleId, sumupCode: claim.transactionCode, hostId: claim.hostId });
      await payments.markFulfilled(id, claim.claimToken, String(order.iOrder));
    }
  }
  return Response.json(view);
}

// app/api/pay/[id]/cancel/route.ts
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  return Response.json(await payments.cancel((await params).id));
}

// app/api/sumup/webhook/route.ts  (SUMUP_WEBHOOK_URL points here)
export async function POST(req: Request) {
  const raw = await req.text();
  const { httpStatus, sessionId } = await payments.handleWebhook(req.url, raw);
  // Optional: fulfil here too (same claimFulfilment pattern); the poll will otherwise do it.
  return new Response(null, { status: httpStatus });
}
```

Notes:
- The amount must come from the server (Quinbook item price), never from the browser.
- Fulfilment (Quinbook order with `paymentHandler: "sumup"` and the transaction code) runs only after `claimFulfilment()` returns a claim. If booking Quinbook fails after a claim, the session stays claimed but not fulfilled: show it in an admin list, do not charge again.
- `SessionView.messageCode` drives the host screen: `SENDING`, `TAP_CARD`, `DECLINED_RETRYING` ("declined, try again, attempt 2 of 3"), `PAID`, `DECLINED_FINAL`, `CANCELLED`, `CHECK_READER` (result unknown: check the Solo/SumUp before anything else), `READER_OFFLINE`, `SETUP_ERROR`.

## How the app uses it

The app's own sale service (`src/lib/order/service.ts`) drives the sale (log, pay, auto re-send, book Quinbook). It talks to SumUp through `src/lib/payment/sumup.ts`, a `PaymentProvider` built on `SumUpClient` from this folder. `PaymentService` here is a complete alternative orchestrator with webhook support; the app does not use it yet (polling only).

## Tests

```
npm test   # tests/sumup.test.ts, tests/sumup-provider.test.ts, tests/sale-service.test.ts
```

Fake SumUp API, no network, no money. Covers: success, decline-retry-success, 3 declines, double tap, paid twice, host cancel, reader busy, reader offline, bad affiliate key, timeout to unknown, amount mismatch, concurrent polls, webhook token/merchant/API verification, no secrets in logs, menu lock and unpair order.
