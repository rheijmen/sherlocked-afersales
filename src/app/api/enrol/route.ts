import { NextResponse } from "next/server";
import { backoffLeft, clearFailures, clientKey, recordFailure } from "@/lib/enrol-backoff";
import { codeFingerprint, cookieOptions, DEVICE_COOKIE, gateConfig, logGateProblems, matchCode, signDevice } from "@/lib/device-gate";

export const dynamic = "force-dynamic";

// POST /api/enrol { code }: the only open API route. A correct code sets this iPad's signed cookie.
// Brute force: codes are >= 16 random characters; on top, failed attempts per client back off
// (per server instance: serverless memory is not shared, the long code is the real protection).
// The code is never logged or echoed.

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function POST(req: Request) {
  const cfg = gateConfig(process.env);
  if (!cfg.enabled) return NextResponse.json({ ok: true, device: null, gate: "off" });
  if (cfg.misconfigured) {
    logGateProblems(cfg.problems);
    return NextResponse.json({ error: "device_gate_misconfigured" }, { status: 503 });
  }

  let code = "";
  try {
    const body = (await req.json()) as { code?: unknown };
    if (typeof body?.code === "string") code = body.code.trim();
  } catch {
    /* empty code */
  }
  const key = clientKey(req);
  // A correct code always passes, also during backoff: all tablets share the Beurs IP (review G4).
  const device = code ? matchCode(cfg.devices, code) : null;
  if (!device) {
    const left = backoffLeft(key);
    if (left) return NextResponse.json({ error: "too_many_attempts", retryAfterS: left }, { status: 429 });
    recordFailure(key);
    await sleep(500);
    return NextResponse.json({ error: "wrong_code" }, { status: 401 });
  }
  clearFailures(key);
  const value = await signDevice(cfg.secret, { d: device.name, f: await codeFingerprint(device.code), r: null, iat: Date.now() });
  const res = NextResponse.json({ ok: true, device: device.name });
  const secure = new URL(req.url).protocol === "https:";
  res.cookies.set(DEVICE_COOKIE, value, cookieOptions(secure));
  return res;
}
