// Normalise SUMUP_API_KEY as pasted into Vercel, and describe what was wrong without leaking it.
//
// SumUp key formats (developer.sumup.com, "API Keys" and the SDK docs): secret keys start with
// `sup_sk_` and authorise server API calls; public keys start with `sup_pk_` and "do not
// authorize server API calls". The key and its length are never logged.

export type KeyNote = "missing" | "bearer_stripped" | "quotes_stripped" | "public_key" | "unexpected_prefix";

export const SECRET_PREFIX = "sup_sk_";
export const PUBLIC_PREFIX = "sup_pk_";

export function normalizeSumUpKey(raw: string | undefined): { key: string; notes: KeyNote[] } {
  const notes: KeyNote[] = [];
  let k = (raw ?? "").trim();
  const unquote = () => {
    const m = /^(["'`])([\s\S]*)\1$/.exec(k);
    if (m) {
      k = m[2].trim();
      if (!notes.includes("quotes_stripped")) notes.push("quotes_stripped");
    }
  };
  unquote();
  if (/^bearer(\s+|$)/i.test(k)) {
    k = k.replace(/^bearer(\s+|$)/i, "").trim();
    notes.push("bearer_stripped");
    unquote(); // "Bearer 'sup_sk_...'"
  }
  if (!k) notes.push("missing");
  else if (k.startsWith(PUBLIC_PREFIX)) notes.push("public_key");
  else if (!k.startsWith(SECRET_PREFIX)) notes.push("unexpected_prefix");
  return { key: k, notes };
}

/** The key from the environment, normalised; undefined when empty (a proxy may inject it). */
export function sumUpApiKey(env: Record<string, string | undefined> = process.env): string | undefined {
  return normalizeSumUpKey(env.SUMUP_API_KEY).key || undefined;
}

const TEXT: Record<KeyNote, string> = {
  missing: "SUMUP_API_KEY is missing",
  bearer_stripped: 'SUMUP_API_KEY had a "Bearer " prefix (stripped; store only the key)',
  quotes_stripped: "SUMUP_API_KEY had surrounding quotes (stripped)",
  public_key: `SUMUP_API_KEY is a public key (${PUBLIC_PREFIX}...); server calls need a secret key (${SECRET_PREFIX}...)`,
  unexpected_prefix: `SUMUP_API_KEY does not start with the secret-key prefix ${SECRET_PREFIX}`,
};

/** Log-safe explanation for a SumUp 401/403: the HTTP status plus what we noticed about the key. */
export function describeKeyRefusal(status: number, env: Record<string, string | undefined> = process.env): string {
  const { notes } = normalizeSumUpKey(env.SUMUP_API_KEY);
  const hints = notes.map((n) => TEXT[n]);
  return `SumUp refused the key (HTTP ${status})${hints.length ? `: ${hints.join("; ")}` : "; key format looks right (sup_sk_), so the key itself is wrong, revoked or for another account"}`;
}
