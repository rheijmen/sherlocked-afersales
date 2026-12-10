import "server-only";
import { osDb, osDbEnabled } from "@/lib/os-db";

/** json.ipWhitelist of the OS app_settings row "aftersales", or null when the OS database is off. */
export async function readOsIpWhitelist(): Promise<unknown | null> {
  if (!osDbEnabled()) return null;
  const rows = await (await osDb()).query(`select json->'ipWhitelist' as list from app_settings where key = $1`, ["aftersales"]);
  const list = rows[0]?.list;
  return typeof list === "string" ? JSON.parse(list) : (list ?? null);
}
