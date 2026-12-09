import { NextResponse } from "next/server";
import { codeFingerprint, cookieOptions, DEVICE_COOKIE, gateConfig, matchCode, signDevice } from "@/lib/device-gate";

export const dynamic = "force-dynamic";

// POST /api/enrol { code }: the only open API route. A correct code sets this iPad's signed cookie.
// Brute force: codes are >= 16 random characters; on top, failed attempts per client back off
// (per server instance: serverless memory is not shared, the long code is the real protection).
// The code is never logged or echoed.

const failures = new Map<string, { n: number; until: number }>();
const clientKey = (req: Request) => (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: Request) {
  const cfg = gateConfig(process.env);
  if (!cfg.enabled) return NextResponse.json({ ok: true, device: null, gate: "off" });
  if (cfg.misconfigured) return NextResponse.json({ error: "device_gate_misconfigured" }, { status: 503 });

  const key = clientKey(req);
  const f = failures.get(key);
  if (f && Date.now() < f.until) return NextResponse.json({ error: "too_many_attempts", retryAfterS: Math.ceil((f.until - Date.now()) / 1000) }, { status: 429 });

  let code = "";
  try {
    code = String(((await req.json()) as { code?: unknown }).code ?? "").trim();
  } catch {
    /* empty code */
  }
  const device = code ? matchCode(cfg.devices, code) : null;
  if (!device) {
    const n = (f?.n ?? 0) + 1;
    failures.set(key, { n, until: Date.now() + Math.min(2 ** n, 300) * 1000 }); // 2 s, 4 s, ... max 5 min
    await sleep(500);
    return NextResponse.json({ error: "wrong_code" }, { status: 401 });
  }
  failures.delete(key);
  const value = await signDevice(cfg.secret, { d: device.name, f: await codeFingerprint(device.code), r: null, iat: Date.now() });
  const res = NextResponse.json({ ok: true, device: device.name });
  const secure = new URL(req.url).protocol === "https:";
  res.cookies.set(DEVICE_COOKIE, value, cookieOptions(secure));
  return res;
}
