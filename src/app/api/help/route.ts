import { NextResponse } from "next/server";
import { commissionLines, type CommissionLine, type CommissionRuleRow } from "@/lib/help";
import { amsterdamDate } from "@/lib/l1nda";
import { osDbConnection } from "@/lib/os-db";

export const dynamic = "force-dynamic";

// GET /api/help: the live answer in the host Help (Rik, 2026-12-15), read-only from Sherlocked OS.
// - commission: latest rule per category from aftersales_commission_rules (never written here)
// On Call (app_settings 'cockpit_on_call') is no longer read: removed from the Help (Rik, 2026-12-16).
// Cached 60 s per instance. Any failure answers null: the tablet then shows its fixed texts and a
// neutral fallback, never an error page.

type HelpData = { commission: CommissionLine[] | null };
let cache: { at: number; data: HelpData } | null = null;
const TTL_MS = 60_000;

async function read(): Promise<HelpData> {
  if (!(process.env.DATABASE_URL ?? "").trim()) return { commission: null };
  const sql = await osDbConnection();
  try {
    const rules = await sql.query(`select category_id, type, value, basis, valid_from from aftersales_commission_rules`, []);
    return { commission: commissionLines(rules as CommissionRuleRow[], amsterdamDate(new Date())) };
  } catch (e) {
    console.error("help: commission rules unreadable", e instanceof Error ? e.message.slice(0, 120) : "error");
    return { commission: null };
  }
}

export async function GET() {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    try {
      cache = { at: Date.now(), data: await read() };
    } catch (e) {
      console.error("help: OS unreachable", e instanceof Error ? e.message.slice(0, 120) : "error");
      return NextResponse.json({ commission: null } satisfies HelpData, { headers: { "Cache-Control": "no-store" } });
    }
  }
  return NextResponse.json(cache.data, { headers: { "Cache-Control": "no-store" } });
}
