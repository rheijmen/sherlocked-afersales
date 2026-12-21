// Device gate: only enrolled iPads may call /api/*. Runtime-agnostic (Web Crypto only), so it
// runs in src/proxy.ts and in route handlers alike. Design: docs/streams/tablets.md section 2.
//
// - Rik sets one long random enrolment code per iPad in DEVICE_CODES ("Beurs 1:<code>,Beurs 2:<code>")
//   and a signing secret in DEVICE_GATE_SECRET (>= 32 characters). Both are server env only:
//   never in the client bundle, never logged.
// - POST /api/enrol checks a code (constant time) and sets a signed HttpOnly cookie.
// - The cookie carries the device name, a fingerprint of that device's current code (changing or
//   removing a code revokes the iPad at once), the bound SumUp reader, and the issue time.
// - Gate on by default when DATA_MODE=live; DEVICE_GATE=on|off overrides.

export const DEVICE_COOKIE = "aftersales_device";
export const MAX_AGE_S = 400 * 24 * 3600; // browsers cap cookie lifetime at 400 days
export const MIN_CODE_LENGTH = 16;

export type Device = { name: string; code: string };
export type DevicePayload = { d: string; f: string; r: string | null; iat: number };

type Env = Record<string, string | undefined>;

/** "Beurs 1:abc...,Beurs 2:def..." -> devices. Codes shorter than MIN_CODE_LENGTH are ignored. */
export function parseDeviceCodes(raw: string | undefined): Device[] {
  return (raw ?? "")
    .split(",")
    .map((part) => {
      const i = part.indexOf(":");
      return i < 0 ? null : { name: part.slice(0, i).trim(), code: part.slice(i + 1).trim() };
    })
    .filter((d): d is Device => !!d && !!d.name && d.code.length >= MIN_CODE_LENGTH);
}

export function gateConfig(env: Env) {
  const override = (env.DEVICE_GATE ?? "").trim().toLowerCase();
  // On by default everywhere (preview, production, demo): only DEVICE_GATE=off opens it, for local dev.
  // Demo mode must never reach the real SumUp account without the gate (tablets review G1).
  const enabled = override !== "off";
  const secret = (env.DEVICE_GATE_SECRET ?? "").trim();
  const devices = parseDeviceCodes(env.DEVICE_CODES);
  const problems = enabled ? deviceConfigProblems(env) : [];
  return { enabled, secret, devices, problems, misconfigured: problems.length > 0 };
}

/**
 * Start-up check of the gate settings. Any problem closes the gate (503) instead of silently
 * dropping a tablet. Messages name entries and devices, never a code or the secret.
 * Format: "Name:code,Name:code". A name may not contain "," or ":" (they are the separators).
 */
export function deviceConfigProblems(env: Env): string[] {
  const out: string[] = [];
  if ((env.DEVICE_GATE_SECRET ?? "").trim().length < 32) out.push("DEVICE_GATE_SECRET missing or shorter than 32 characters");
  const raw = (env.DEVICE_CODES ?? "").trim();
  if (!raw) out.push("DEVICE_CODES missing");
  const names = new Set<string>();
  const codes = new Set<string>();
  if (raw)
    raw.split(",").forEach((part, n) => {
      const entry = `DEVICE_CODES entry ${n + 1}`;
      const i = part.indexOf(":");
      if (!part.trim()) return out.push(`${entry} is empty (stray ",")`);
      if (i < 0) return out.push(`${entry} has no ":" (a device name may not contain ",")`);
      const name = part.slice(0, i).trim();
      const code = part.slice(i + 1).trim();
      if (!name) out.push(`${entry} has no device name`);
      if (code.includes(":")) out.push(`${entry} ("${name}") has a second ":" (a device name may not contain ":")`);
      if (code.length < MIN_CODE_LENGTH) out.push(`${entry} ("${name}") has a code shorter than ${MIN_CODE_LENGTH} characters`);
      if (names.has(name)) out.push(`${entry}: device name "${name}" appears twice`);
      if (codes.has(code.toUpperCase())) out.push(`${entry} ("${name}") reuses another device's code`);
      names.add(name);
      codes.add(code.toUpperCase());
    });
  const readers = (env.DEVICE_READERS ?? "").trim();
  if (readers)
    readers.split(",").forEach((part, n) => {
      const entry = `DEVICE_READERS entry ${n + 1}`;
      const i = part.indexOf(":");
      if (i < 0) return out.push(`${entry} has no ":" (a device name may not contain ",")`);
      const name = part.slice(0, i).trim();
      const reader = part.slice(i + 1).trim();
      if (reader.includes(":")) out.push(`${entry} ("${name}") has a second ":" (a device name may not contain ":")`);
      else if (!reader) out.push(`${entry} ("${name}") has no reader id`);
      if (!names.has(name)) out.push(`${entry}: "${name}" is not a device in DEVICE_CODES`);
    });
  return out;
}

let logged = "";
/** Log gate problems once per server instance (no codes or secret in the text). */
export function logGateProblems(problems: string[]) {
  const text = problems.join("; ");
  if (!text || text === logged) return;
  logged = text;
  console.error(`[device-gate] code route off (${text}); access only via the IP whitelist, 503 while that list is empty or unreadable`);
}

const enc = new TextEncoder();
const b64url = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => {
  const bin = atob(s.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((s.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

/** Constant-time comparison of two strings (no early exit on the first difference). */
export function safeEqual(a: string, b: string): boolean {
  const x = enc.encode(a);
  const y = enc.encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

async function hmac(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64url(new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(data))));
}

/** Short fingerprint of a device code; a changed code no longer matches old cookies. */
export async function codeFingerprint(code: string): Promise<string> {
  return b64url(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(`device-code:${code}`)))).slice(0, 22);
}

/** Finds the device whose code matches, comparing every code in constant time. */
export function matchCode(devices: Device[], code: string): Device | null {
  let hit: Device | null = null;
  // Case-insensitive (the iPad keyboard auto-capitalises), still constant-time per device.
  const typed = code.toUpperCase();
  for (const d of devices) if (safeEqual(d.code.toUpperCase(), typed) && !hit) hit = d;
  return hit;
}

export async function signDevice(secret: string, payload: DevicePayload): Promise<string> {
  const body = b64url(enc.encode(JSON.stringify(payload)));
  return `${body}.${await hmac(secret, body)}`;
}

/**
 * Verifies a cookie value: signature, a device that still exists with the same code, not too old.
 * Returns the payload or null. Never throws on malformed input.
 */
export async function verifyDevice(
  cookie: string | undefined,
  cfg: { secret: string; devices: Device[] },
  now = Date.now(),
): Promise<DevicePayload | null> {
  if (!cookie || cfg.secret.length < 32) return null;
  const dot = cookie.indexOf(".");
  if (dot <= 0) return null;
  const body = cookie.slice(0, dot);
  const sig = cookie.slice(dot + 1);
  if (!safeEqual(sig, await hmac(cfg.secret, body))) return null;
  let p: DevicePayload;
  try {
    p = JSON.parse(new TextDecoder().decode(fromB64url(body)));
  } catch {
    return null;
  }
  if (typeof p?.d !== "string" || typeof p.f !== "string" || typeof p.iat !== "number") return null;
  if (now - p.iat > MAX_AGE_S * 1000 || p.iat > now + 60_000) return null;
  const device = cfg.devices.find((d) => d.name === p.d);
  if (!device || !safeEqual(p.f, await codeFingerprint(device.code))) return null; // revoked or code changed
  return { d: p.d, f: p.f, r: typeof p.r === "string" ? p.r : null, iat: p.iat };
}

/** Set-Cookie attributes: HttpOnly, SameSite=Strict, Secure except on plain-http localhost. */
export function cookieOptions(secure: boolean) {
  return { httpOnly: true, sameSite: "strict" as const, secure, path: "/", maxAge: MAX_AGE_S };
}

// Headers the proxy sets for route handlers after a successful check (incoming copies are stripped).
export const DEVICE_HEADER = "x-aftersales-device";
export const DEVICE_READER_HEADER = "x-aftersales-device-reader";
/** How this request got in: "device" (enrolled, signed cookie) or "ip" (whitelisted address, no device identity). Set by the proxy only. */
export const ACCESS_HEADER = "x-aftersales-access";

/** Device names may contain spaces, " | " or non-ASCII; the proxy URI-encodes them in the header. */
export function encodeDeviceHeader(name: string): string {
  return encodeURIComponent(name);
}

export function deviceFromHeaders(headers: Headers): string | null {
  const raw = headers.get(DEVICE_HEADER);
  if (!raw) return null;
  try {
    return decodeURIComponent(raw);
  } catch {
    return null;
  }
}

