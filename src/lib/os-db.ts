import "server-only";
import "@/lib/demo-pin"; // DEMO PIN, branch demo/pickup only
import { serverEnv } from "@/lib/env";
import type { SqlClient } from "@/lib/order/os-log";

// The one connection to the Sherlocked OS database (same DATABASE_URL as OS). Only opened when
// OS_SALES_LOG_ENABLED is on and DATABASE_URL is set; otherwise the driver is not even loaded.
// postgres.js with prepare: false, as in OS (pooler). Small pool per serverless instance.

let client: Promise<SqlClient> | null = null;

export const osDbEnabled = () => serverEnv().osSalesLog && !!(process.env.DATABASE_URL ?? "").trim();

export function osDb(): Promise<SqlClient> {
  if (!osDbEnabled()) return Promise.reject(new Error("OS database is off (OS_SALES_LOG_ENABLED / DATABASE_URL)"));
  return osDbConnection();
}

/** The same shared connection without the sales-log switch, for readers with their own switch (IP whitelist). */
export function osDbConnection(): Promise<SqlClient> {
  if (!(process.env.DATABASE_URL ?? "").trim()) return Promise.reject(new Error("OS database is off (DATABASE_URL)"));
  client ??= (async () => {
    const { default: postgres } = await import("postgres");
    const pg = postgres((process.env.DATABASE_URL ?? "").trim(), { prepare: false, max: 3, idle_timeout: 20 });
    return { query: (text, params) => pg.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]> };
  })();
  return client;
}
