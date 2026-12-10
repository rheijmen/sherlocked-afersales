import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { OS_WHITELIST_SQL, osWhitelistEnabled } from "@/lib/ip-allowlist";
import { osDbConnection } from "@/lib/os-db";

/**
 * The active addresses assigned to the Aftersales Shop in the OS table beurs_ip_whitelist
 * (Beurs Settings), as [{ip}], or null when the read is switched off. Throws when the table or the
 * database is not there; loadAllowlist then keeps the last good list or falls back to ALLOWED_IPS.
 */
export async function readOsIpWhitelist(): Promise<unknown | null> {
  if (!osWhitelistEnabled(process.env)) return null;
  const rows = await (await osDbConnection()).query(OS_WHITELIST_SQL, ["aftersales_shop"]);
  return rows.map((r) => ({ ip: r.address }));
}
