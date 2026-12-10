import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only

// Read-only connection check of the Sherlocked OS database for the preview, before the sale log
// is switched on. Works with DATABASE_URL alone (OS_SALES_LOG_ENABLED may still be off).
// Everything runs in one READ ONLY transaction; the answer holds booleans and names only, no rows.

export const EXPECTED: Record<string, string[]> = {
  aftersales_sales: ["sale_id", "status", "host_id", "host_name", "location_id", "sold_at", "payment_channel", "payment_reference", "quinbook_order_id", "created_at", "updated_at"],
  aftersales_sale_lines: ["sale_id", "line_id", "product_id", "product_name", "category_id", "quantity", "unit_price_paid_cents", "vat_rate_bps"],
  aftersales_app_sessions: ["sale_id", "state", "updated_at"],
  app_settings: ["key", "json"],
};
// What the writer needs per table (the session store also purges finished sales).
const NEEDS: Record<string, string[]> = {
  aftersales_sales: ["SELECT", "INSERT", "UPDATE"],
  aftersales_sale_lines: ["SELECT", "INSERT"],
  aftersales_app_sessions: ["SELECT", "INSERT", "UPDATE", "DELETE"],
  app_settings: ["SELECT"],
};

type Query = (text: string, params?: unknown[]) => Promise<Record<string, unknown>[]>;

export type OsHealth = {
  ok: boolean;
  connected: boolean;
  tables: Record<string, { exists: boolean; missingColumns: string[]; missingPrivileges: string[] }>;
  hostListMode: string | null;
  /** Lines with an unknown tax group are written with vat_rate_bps = null; false means such a line would fail. */
  vatRateNullable: boolean | null;
  error?: string;
};

/** The checks themselves, against any read-only query function (tested with a fake). */
export async function checkOs(q: Query): Promise<OsHealth> {
  await q("select 1");
  const tables: OsHealth["tables"] = {};
  let vatRateNullable: boolean | null = null;
  for (const [t, cols] of Object.entries(EXPECTED)) {
    const [{ reg }] = (await q("select to_regclass($1)::text as reg", [`public.${t}`])) as { reg: string | null }[];
    if (!reg) {
      tables[t] = { exists: false, missingColumns: cols, missingPrivileges: NEEDS[t] };
      continue;
    }
    const colRows = await q("select column_name, is_nullable from information_schema.columns where table_schema = 'public' and table_name = $1", [t]);
    const have = new Set(colRows.map((r) => String(r.column_name)));
    if (t === "aftersales_sale_lines") {
      const vat = colRows.find((r) => r.column_name === "vat_rate_bps");
      vatRateNullable = vat ? vat.is_nullable === "YES" : null;
    }
    const missingPrivileges: string[] = [];
    for (const p of NEEDS[t]) {
      const [{ ok }] = (await q("select has_table_privilege(current_user, $1, $2) as ok", [`public.${t}`, p])) as { ok: boolean }[];
      if (!ok) missingPrivileges.push(p);
    }
    tables[t] = { exists: true, missingColumns: cols.filter((c) => !have.has(c)), missingPrivileges };
  }
  let hostListMode: string | null = null;
  if (tables.app_settings.exists) {
    const rows = await q("select json->>'hostListMode' as mode from app_settings where key = $1", ["aftersales"]);
    const mode = rows[0]?.mode;
    hostListMode = mode === "recent" || mode === "today" ? mode : mode == null ? null : "unknown value";
  }
  const ok = Object.values(tables).every((t) => t.exists && !t.missingColumns.length && !t.missingPrivileges.length);
  return { ok, connected: true, tables, hostListMode, vatRateNullable };
}

/** Opens a short-lived connection with DATABASE_URL, runs checkOs in a READ ONLY transaction, closes. */
export async function osHealth(): Promise<OsHealth | { ok: false; connected: false; error: string }> {
  const url = (process.env.DATABASE_URL ?? "").trim();
  if (!url) return { ok: false, connected: false, error: "DATABASE_URL is not set" };
  const { default: postgres } = await import("postgres");
  const pg = postgres(url, { prepare: false, max: 1, connect_timeout: 8, idle_timeout: 5 });
  try {
    return await pg.begin("read only", (tx) => checkOs((text, params) => tx.unsafe(text, (params ?? []) as never[]) as unknown as Promise<Record<string, unknown>[]>));
  } catch (e) {
    // Error codes and messages only; postgres.js does not put the connection string in errors.
    const code = (e as { code?: string }).code;
    return { ok: false, connected: false, error: `${code ? `${code}: ` : ""}${e instanceof Error ? e.message : String(e)}`.slice(0, 200) };
  } finally {
    await pg.end({ timeout: 2 }).catch(() => {});
  }
}
