import "server-only";

// Which iPad uses which Solo, server-side.
// - DEVICE_READERS (optional env, "Beurs 1:rdr_...,Beurs 2:rdr_..."): a fixed binding. When set for a
//   device, that is its reader, full stop; the tablet cannot pick another one.
// - Otherwise the tablet picks once; the choice lives in its signed device cookie (so the server,
//   not the browser, decides which Solo a sale goes to) and in this in-memory registry, used only
//   to warn when two iPads pick the same Solo. The registry is per server instance (serverless);
//   a durable registry needs the OS database (aftersales app settings), not built yet.

export function fixedReaders(raw = process.env.DEVICE_READERS): Map<string, string> {
  const m = new Map<string, string>();
  for (const part of (raw ?? "").split(",")) {
    const i = part.indexOf(":");
    if (i > 0) m.set(part.slice(0, i).trim(), part.slice(i + 1).trim());
  }
  return m;
}

const registry = new Map<string, { device: string; at: number }>(); // readerId -> last device
const TTL_MS = 24 * 3600 * 1000;

/** Another device that uses this reader (fixed binding or picked in the last 24 h), if any. */
export function readerUsedBy(readerId: string, device: string): string | null {
  for (const [d, r] of fixedReaders()) if (r === readerId && d !== device) return d;
  const hit = registry.get(readerId);
  return hit && hit.device !== device && Date.now() - hit.at < TTL_MS ? hit.device : null;
}

export function rememberBinding(readerId: string, device: string) {
  for (const [r, v] of registry) if (v.device === device && r !== readerId) registry.delete(r);
  registry.set(readerId, { device, at: Date.now() });
}

/** Devices per reader, for the picker ("in gebruik door Beurs 2"). */
export function usedByMap(device: string, readerIds: string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const id of readerIds) {
    const other = readerUsedBy(id, device);
    if (other) out[id] = other;
  }
  return out;
}
