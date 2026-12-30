// Cross-site request guard for /api writes (security review 2026-12-15, Medium).
// A web page opened on a whitelisted IP could otherwise POST to the API: the IP gate lets it through
// and text/plain bodies were parsed as JSON. A write must therefore
//   1. come from this site: Sec-Fetch-Site "same-origin", or, where a browser does not send that
//      header (Safari before 16.4), an Origin whose host is this host; and
//   2. carry Content-Type application/json, which a cross-site form or no-cors fetch cannot send
//      without a CORS preflight that this API never answers.
// Reads (GET/HEAD/OPTIONS) are not affected.

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);

export type CsrfRefusal = "cross_site" | "content_type";

export function csrfRefusal(method: string, headers: Headers): CsrfRefusal | null {
  if (SAFE.has(method.toUpperCase())) return null;

  const site = headers.get("sec-fetch-site");
  if (site !== null) {
    if (site !== "same-origin") return "cross_site";
  } else {
    const origin = headers.get("origin");
    const host = headers.get("x-forwarded-host") ?? headers.get("host");
    if (!origin || !host || hostOf(origin) !== host.toLowerCase()) return "cross_site";
  }

  const type = (headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (type !== "application/json") return "content_type";
  return null;
}

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host.toLowerCase();
  } catch {
    return null;
  }
}
