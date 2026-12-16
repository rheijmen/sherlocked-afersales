// Shared helpers for the phase 0 Quinbook proof scripts. Throwaway code.
//
// Conventions follow rheijmen/Sherlocked-quinbook26 (src/lib/client.ts):
// env vars QUINBOOK_BASE_URL / QUINBOOK_CLIENT_ID / QUINBOOK_CLIENT_SECRET,
// client_credentials grant on POST /v1/auth/token, Bearer token on every call.
//
// Zero dependencies: Node >= 20 (built-in fetch). Load a local .env with
//   node --env-file=.env scripts/phase0/<script>.mjs
// Behind an HTTPS proxy (cloud sessions), Node's fetch ignores HTTPS_PROXY unless
//   NODE_USE_ENV_PROXY=1 (Node >= 22.21) is set.
//
// Safety rules baked in:
// - Secrets come only from env vars and are never printed (tokens are masked).
// - Every request is logged with method, path, status and x-request-id to
//   scripts/phase0/out/<script>.jsonl (gitignored). Authorization is never logged.
// - Write calls only happen when the caller passes --execute (see isExecute()).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
export const OUT_DIR = path.join(here, "out");

export const args = process.argv.slice(2);
export const hasFlag = (name) => args.includes(name);
export function flagValue(name, fallback = undefined) {
  const i = args.indexOf(name);
  if (i === -1 || i === args.length - 1) return fallback;
  return args[i + 1];
}
export const isExecute = () => hasFlag("--execute");

export function loadEnv() {
  const base = process.env.QUINBOOK_BASE_URL || "https://api3.quinbook.com";
  const id = process.env.QUINBOOK_CLIENT_ID;
  const secret = process.env.QUINBOOK_CLIENT_SECRET;
  const missing = [];
  if (!id) missing.push("QUINBOOK_CLIENT_ID");
  if (!secret) missing.push("QUINBOOK_CLIENT_SECRET");
  if (missing.length) {
    console.error(`Missing env vars: ${missing.join(", ")}. Not run: credentials missing.`);
    process.exit(2);
  }
  return { base: base.replace(/\/$/, ""), id, secret };
}

export function mask(value) {
  if (!value || typeof value !== "string") return value;
  return `${value.slice(0, 4)}...(${value.length} chars)`;
}

let logFile = null;
export function startLog(scriptName) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  logFile = path.join(OUT_DIR, `${scriptName}.jsonl`);
  console.log(`[log] ${path.relative(process.cwd(), logFile)}`);
}
function writeLog(entry) {
  if (!logFile) return;
  fs.appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...entry }) + "\n");
}

export function saveJson(name, data) {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const f = path.join(OUT_DIR, name);
  fs.writeFileSync(f, JSON.stringify(data, null, 2));
  return f;
}
export function readJson(name) {
  const f = path.join(OUT_DIR, name);
  return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : null;
}

// Decode a JWT payload (claims only, never the signature).
export function jwtClaims(token) {
  const parts = String(token).split(".");
  if (parts.length < 2) return null;
  try {
    return JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }
}

let cached = null;
export async function getToken() {
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached;
  const env = loadEnv();
  const url = `${env.base}/v1/auth/token`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({
      grant_type: "client_credentials",
      client_id: env.id,
      client_secret: env.secret,
      device_type: "script",
      device_info: "sherlocked-aftersales phase0",
    }),
  });
  const text = await res.text();
  const reqId = res.headers.get("x-request-id");
  writeLog({ method: "POST", path: "/v1/auth/token", status: res.status, requestId: reqId });
  if (!res.ok) {
    // OAuth errors are { error, error_description }; they carry no secrets.
    throw new Error(`Auth failed: HTTP ${res.status}, x-request-id ${reqId}, body ${text.slice(0, 500)}`);
  }
  const json = JSON.parse(text);
  cached = { ...json, expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return cached;
}

export function tokenSummary(tok) {
  return {
    access_token: mask(tok.access_token),
    refresh_token: tok.refresh_token ? mask(tok.refresh_token) : null,
    session: tok.session ? mask(tok.session) : null,
    token_type: tok.token_type,
    expires_in: tok.expires_in,
    company_id: tok.company_id,
    scope: tok.scope,
  };
}

/**
 * Call the API. Never throws on HTTP errors: returns { status, requestId, body, ok }.
 * opts.write must be true for any non-GET call, and then --execute must be set,
 * unless opts.allowWithoutExecute is true (only for calls that cannot create data).
 */
export async function api(method, apiPath, body = undefined, opts = {}) {
  if (method !== "GET" && !opts.allowWithoutExecute && !isExecute()) {
    console.log(`[dry-run] ${method} ${apiPath}`);
    if (body !== undefined) console.log(`[dry-run] body ${JSON.stringify(body, null, 2)}`);
    writeLog({ dryRun: true, method, path: apiPath, requestBody: body });
    return { status: 0, dryRun: true, ok: false, body: null, requestId: null };
  }
  const env = loadEnv();
  const tok = await getToken();
  const headers = { Authorization: `Bearer ${tok.access_token}`, Accept: "application/json" };
  if (opts.headers) Object.assign(headers, opts.headers);
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  } else if (opts.emptyJsonBody) {
    headers["Content-Type"] = "application/json";
  }
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${env.base}${apiPath}`, init);
    if (res.status === 429 && attempt === 0) {
      const wait = Number(res.headers.get("retry-after") || 1) * 1000;
      await new Promise((r) => setTimeout(r, wait));
      continue;
    }
    const text = await res.text();
    let parsed = text;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      /* keep raw text */
    }
    const requestId = res.headers.get("x-request-id");
    const out = { status: res.status, ok: res.ok, requestId, server: res.headers.get("server"), body: parsed };
    writeLog({
      method,
      path: apiPath,
      requestBody: body,
      status: res.status,
      requestId,
      server: out.server,
      responseBody: opts.logBody === false ? "(omitted)" : parsed,
    });
    return out;
  }
}

export function show(label, res, bodyPreview = 1500) {
  const head = `${label}: HTTP ${res.status}${res.requestId ? `, x-request-id ${res.requestId}` : ""}`;
  console.log(head);
  if (res.dryRun || bodyPreview === 0) return;
  const s = typeof res.body === "string" ? res.body : JSON.stringify(res.body, null, 2);
  if (s) console.log(s.length > bodyPreview ? `${s.slice(0, bodyPreview)}\n...(${s.length} chars, full body in out/ log)` : s);
}

export function pick(obj, keys) {
  if (!obj || typeof obj !== "object") return obj;
  const o = {};
  for (const k of keys) if (k in obj) o[k] = obj[k];
  return o;
}

export function assertTestName(value, what) {
  if (!String(value || "").startsWith("TEST-")) {
    console.error(`Refusing: ${what} must start with "TEST-" (got "${value}").`);
    process.exit(3);
  }
}

export function requireRiksOk(question) {
  if (!hasFlag("--riks-ok")) {
    console.error(
      `\n${question} is NOT TO RUN without Rik's explicit OK.\n` +
        `It touches live bookings, mail or bookkeeping. Dry-run only.\n` +
        `Re-run with --riks-ok --execute once Rik has said yes, and note the date of his OK in docs/streams/quinbook.md.\n`,
    );
    return false;
  }
  return true;
}
