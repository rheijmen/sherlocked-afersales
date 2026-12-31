import "server-only";
import { serverEnv } from "@/lib/env";
import type { SqlClient } from "@/lib/order/os-log";

// The one connection to the Sherlocked OS database (same DATABASE_URL as OS). Only opened when
// OS_SALES_LOG_ENABLED is on and DATABASE_URL is set; otherwise the driver is not even loaded.
// postgres.js with prepare: false, as in OS (pooler). Small pool per serverless instance.

type Tx = { unsafe(text: string, params?: never[]): Promise<unknown> };
type Connection = SqlClient & { begin(work: (tx: Tx) => Promise<void>): Promise<unknown> };

let client: Promise<Connection> | null = null;

export const osDbEnabled = () => serverEnv().osSalesLog && !!(process.env.DATABASE_URL ?? "").trim();

export function osDb(): Promise<Connection> {
  if (!osDbEnabled()) return Promise.reject(new Error("OS database is off (OS_SALES_LOG_ENABLED / DATABASE_URL)"));
  return osDbConnection();
}

/** The same shared connection without the sales-log switch, for readers with their own switch (IP whitelist). */
export function osDbConnection(): Promise<Connection> {
  if (!(process.env.DATABASE_URL ?? "").trim()) return Promise.reject(new Error("OS database is off (DATABASE_URL)"));
  client ??= (async () => {
    const { default: postgres } = await import("postgres");
    const pg = postgres((process.env.DATABASE_URL ?? "").trim(), { prepare: false, max: 3, idle_timeout: 20 });
    return { query: (text, params) => pg.unsafe(text, params as never[]) as unknown as Promise<Record<string, unknown>[]>, begin: (work) => pg.begin((tx) => work(tx as unknown as Tx)) };
  })();
  return client;
}

/** How long to wait for another holder; a cart is open for a few seconds. */
const LOCK_WAIT = "12s";

/**
 * Runs work while holding a named lock that all instances share. The lock lives in a transaction (the
 * pooler gives no fixed session), so it is gone as soon as the transaction or the connection ends.
 * work runs exactly once: when the lock cannot be had (database away, wait too long) it runs without it.
 */
export async function withDbLock<T>(name: string, work: () => Promise<T>): Promise<T> {
  const started: { run?: Promise<T> } = {};
  try {
    const db = await osDb();
    await db.begin(async (tx) => {
      await tx.unsafe(`set local lock_timeout = '${LOCK_WAIT}'`);
      await tx.unsafe("select pg_advisory_xact_lock(hashtext($1))", [name] as never[]);
      started.run = work();
      await started.run.catch(() => undefined); // the outcome is returned below
    });
  } catch (e) {
    console.warn(`lock ${name}: ${started.run ? "lost" : "not available, going on without it"}`, { message: e instanceof Error ? e.message.slice(0, 200) : "error" });
  }
  return started.run ?? work();
}
