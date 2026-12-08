# sherlocked-aftersales

After-sales at the Sherlocked Beurs: value vouchers and shop items sold by hosts in a few taps.
Start with CLAUDE.md. The plan lives in docs/PLAN.md, decisions in docs/DECISIONS.md, stream work in docs/streams/.

## Host app (phase 1 skeleton)

Next.js PWA in `src/`. Details, status and hand-overs: `docs/streams/app.md`.

```bash
npm install
npm test
npm run dev   # http://localhost:3000, demo data, simulated payments
```

Config: `.env.example`. Live Quinbook reads need `DATA_MODE=live` plus the Quinbook credentials; orders stay off until `ORDERS_ENABLED` is set (Rik's OK needed).
