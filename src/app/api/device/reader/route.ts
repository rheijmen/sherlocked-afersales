import { NextResponse } from "next/server";
import { ACCESS_HEADER, codeFingerprint, cookieOptions, DEVICE_COOKIE, deviceFromHeaders, gateConfig, signDevice } from "@/lib/device-gate";
import { fixedReaders, readerUsedBy, rememberBinding } from "@/lib/device-binding";
import { isPairedReader } from "@/lib/readers";

export const dynamic = "force-dynamic";

// POST /api/device/reader { readerId, force? }: bind this iPad to a paired Solo, server-side.
// 409 { usedBy } when another iPad uses that Solo, unless force (the host confirmed on purpose).
export async function POST(req: Request) {
  const cfg = gateConfig(process.env);
  let body: { readerId?: unknown; force?: unknown } = {};
  try {
    body = await req.json();
  } catch {
    /* empty */
  }
  const readerId = typeof body.readerId === "string" ? body.readerId : "";
  if (!readerId || !(await isPairedReader(readerId))) return NextResponse.json({ error: "unknown_reader" }, { status: 400 });

  // Gate off (demo), or a tablet that got in by its whitelisted IP address: nothing to bind on the
  // server; the tablet keeps its choice locally and sends it with each sale.
  if (!cfg.enabled || req.headers.get(ACCESS_HEADER) === "ip") return NextResponse.json({ ok: true, device: null });

  const name = deviceFromHeaders(req.headers);
  const device = cfg.devices.find((d) => d.name === name);
  if (!device) return NextResponse.json({ error: "device_not_enrolled" }, { status: 401 });
  const fixed = fixedReaders().get(device.name);
  if (fixed && fixed !== readerId) return NextResponse.json({ error: "reader_fixed", readerId: fixed }, { status: 409 });
  const usedBy = readerUsedBy(readerId, device.name);
  if (usedBy && body.force !== true) return NextResponse.json({ error: "reader_in_use", usedBy }, { status: 409 });

  rememberBinding(readerId, device.name);
  const value = await signDevice(cfg.secret, { d: device.name, f: await codeFingerprint(device.code), r: readerId, iat: Date.now() });
  const res = NextResponse.json({ ok: true, device: device.name, readerId, ...(usedBy ? { warning: "reader_in_use", usedBy } : {}) });
  res.cookies.set(DEVICE_COOKIE, value, cookieOptions(new URL(req.url).protocol === "https:"));
  return res;
}
