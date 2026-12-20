/**
 * What the access gate told the client, and what the blocked screen shows (bug 2026-12-10: a code field
 * appeared on production while no codes exist). One reading for every route (/api/config, /api/catalogue,
 * any other), so the screen never depends on which request was refused first.
 */
export type GateInfo = {
  /** ip_not_allowed: whitelist exists, this address is not on it. no_code: no whitelist, codes exist.
   *  list_unavailable: no codes and the OS whitelist is empty or unreadable right now. */
  reason?: "ip_not_allowed" | "no_code" | "list_unavailable";
  ip?: string | null;
  /** True only when the server says a code can be entered (DEVICE_CODES set and valid). */
  adminRoute?: boolean;
};

/** The gate's refusal from a response status and JSON body; null when it is not a gate refusal. */
export function gateInfoFrom(status: number, body: unknown): GateInfo | null {
  const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
  const ip = typeof b.ip === "string" ? b.ip : null;
  if (status === 503 && b.error === "device_gate_misconfigured") return { reason: "list_unavailable", ip, adminRoute: false };
  if (status !== 401) return null;
  const reason = b.reason === "ip_not_allowed" || b.reason === "no_code" ? b.reason : undefined;
  // Since the security review (2026-12-15) the server sends no adminRoute; the caller's own ip is back
  // for ip_not_allowed and list_unavailable (Rik, 2026-12-20). "no_code" is only sent when valid codes
  // exist (no whitelist), so that reason alone offers the code route.
  return { reason, ip, adminRoute: b.adminRoute === true || reason === "no_code" };
}

/** Prefer the refusal that carries an address. */
export function mergeGateInfo(a?: GateInfo | null, b?: GateInfo | null): GateInfo | null {
  if (!a) return b ?? null;
  if (!b) return a;
  return a.ip ? a : b.ip ? b : a;
}

export type EnrolView = { title: string; lines: string[]; showIp: boolean; showCode: boolean; retry: boolean };

/** The blocked screen. A code field only when the server explicitly offers the code route. */
export function enrolView(info: GateInfo | null | undefined): EnrolView {
  const showCode = info?.adminRoute === true;
  if (info?.reason === "no_code" && showCode)
    return { title: "Connect this iPad | Koppel deze iPad", lines: [], showIp: false, showCode, retry: false };
  if (info?.reason === "list_unavailable")
    return {
      title: "No access from here | Geen toegang vanaf hier",
      lines: [
        "The list of allowed addresses cannot be read right now. Try again in a minute. | De lijst met toegestane adressen is nu niet te lezen. Probeer het over een minuut opnieuw.",
        "Still blocked? Tell a manager: the list is in Sherlocked OS (Beurs Settings). | Blijft het dicht? Meld het een manager: de lijst staat in Sherlocked OS (Beurs Settings).",
      ],
      showIp: !!info.ip,
      showCode: false,
      retry: true,
    };
  return {
    title: "No access from here | Geen toegang vanaf hier",
    lines: [
      "This address is not on the list. | Dit adres staat niet op de lijst.",
      "The shop only opens on the Sherlocked network. An admin can add this address in Sherlocked OS (Beurs Settings). | De shop werkt alleen op het netwerk van Sherlocked. Een admin kan dit adres toevoegen in Sherlocked OS (Beurs Settings).",
      ...(showCode ? ["Admin? Enter your code. | Admin? Vul je code in."] : []),
    ],
    showIp: !!info?.ip,
    showCode,
    retry: true,
  };
}
