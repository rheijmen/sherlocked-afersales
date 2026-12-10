// Shared helpers for the phase 0 SumUp proof scripts. Throwaway code.
//
// Auth: these scripts never read, send or print a SumUp API key. In this
// environment the egress proxy injects `Authorization: Bearer <key>` for
// api.sumup.com. Outside this environment, run them behind an equivalent
// proxy, or add the header yourself in api() below (from an env var, never
// hard-coded).
//
// Node 22 fetch ignores HTTPS_PROXY unless NODE_USE_ENV_PROXY=1 is set; the
// scripts set it for themselves by re-spawning (see ensureProxyEnv).

import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const BASE = "https://api.sumup.com";
const UA = "sherlocked-aftersales-phase0/0.1";
const HERE = dirname(fileURLToPath(import.meta.url));

export function ensureProxyEnv() {
  if (process.env.HTTPS_PROXY && process.env.NODE_USE_ENV_PROXY !== "1") {
    const r = spawnSync(process.execPath, ["--no-warnings", ...process.argv.slice(1)], {
      stdio: "inherit",
      env: { ...process.env, NODE_USE_ENV_PROXY: "1" },
    });
    process.exit(r.status ?? 1);
  }
}

export function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  if (i === -1) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith("--") ? true : v;
}

export async function api(method, path, { query, body } = {}) {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(query ?? {})) {
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
    else if (v !== undefined) url.searchParams.set(k, String(v));
  }
  const headers = { "User-Agent": UA, Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json;
  try { json = text ? JSON.parse(text) : null; } catch { json = { _raw: text.slice(0, 500) }; }
  return { status: res.status, json, url: url.pathname + url.search };
}

// ---------- redaction ----------

export function maskEmail(s) {
  if (typeof s !== "string" || !s.includes("@")) return s;
  const [local, domain] = s.split("@");
  return `${local.slice(0, 1)}***@${domain}`;
}

const DROP = new Set([
  "payment_account_reference", "auth_code", "authorization_code", "iban", "sort_code",
  "lat", "lon", "horizontal_accuracy", "location", "uuid", "emv_data", "acquirer_data",
  "mobile_phone", "landline", "phone", "phone_number", "date_of_birth", "national_id",
  "address", "trading_address", "address_line1", "address_line2", "post_code",
  "first_name", "last_name", "picture", "business_owners", "personal_profile",
  "company_registration_number", "vat_id", "tid", "signature", "key",
  "bin", "token", "pan", "stan", "card_application_data", "pin", "passcode", "attributes",
]);
const NAME_KEYS = new Set(["nickname", "name_on_card", "cardholder_name"]);

export function redact(value, key = "") {
  if (Array.isArray(value)) return value.map((v) => redact(v, key));
  if (value && typeof value === "object") {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (DROP.has(k)) { out[k] = "[redacted]"; continue; }
      if (k === "last_4_digits") { out[k] = "****"; continue; }
      if (NAME_KEYS.has(k) && typeof v === "string") { out[k] = v ? `${v.slice(0, 1)}***` : v; continue; }
      out[k] = redact(v, k);
    }
    return out;
  }
  if (typeof value === "string" && /[^\s@]+@[^\s@]+\.[^\s@]+/.test(value)) return maskEmail(value);
  return value;
}

// Lists every key path present in a set of objects, e.g. "items[].price.taxes[].id".
export function keyPaths(objs) {
  const seen = new Map();
  const walk = (v, p) => {
    if (Array.isArray(v)) { v.forEach((x) => walk(x, `${p}[]`)); return; }
    if (v && typeof v === "object") {
      for (const [k, x] of Object.entries(v)) {
        const kp = p ? `${p}.${k}` : k;
        const nonEmpty = !(x === null || x === "" || (Array.isArray(x) && x.length === 0));
        seen.set(kp, (seen.get(kp) ?? 0) + (nonEmpty ? 1 : 0));
        walk(x, kp);
      }
    }
  };
  objs.forEach((o) => walk(o, ""));
  return Object.fromEntries([...seen.entries()].sort());
}

export function save(name, data) {
  const dir = join(HERE, "out");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, name);
  writeFileSync(file, JSON.stringify(data, null, 2) + "\n");
  return file;
}

export async function merchantCode() {
  if (process.env.SUMUP_MERCHANT_CODE) return process.env.SUMUP_MERCHANT_CODE;
  const me = await api("GET", "/v0.1/me");
  if (me.status !== 200) throw new Error(`GET /v0.1/me -> ${me.status}`);
  return me.json?.merchant_profile?.merchant_code;
}
