import { NextResponse } from "next/server";
import { commissionLines, parseOnCall, type CommissionLine, type CommissionRuleRow, type OnCall } from "@/lib/help";
import { amsterdamDate } from "@/lib/l1nda";
import { osDbConnection } from "@/lib/os-db";

export const dynamic = "force-dynamic";

// GET /api/help: the two live answers in the host Help (Rik, 2026-12-15), read-only from Sherlocked OS.
// - commission: latest rule per category from aftersales_commission_rules (never written here)
// - onCall: app_settings key 'cockpit_on_call' (text + room captains; never who saved it)
// Cached 60 s per instance. Any failure answers null for that part: the tablet then shows its fixed
// texts and a neutral fallback, never an error page.

type HelpData = { commission: CommissionLine[] | null; onCall: OnCall | null; onCallSet: boolean | null };
let cache: { at: number; data: HelpData } | null = null;
const TTL_MS = 60_000;

async function read(): Promise<HelpData> {
  if (!(process.env.DATABASE_URL ?? "").trim()) return { commission: null, onCall: null, onCallSet: null };
  const sql = await osDbConnection();
  const [rules, onCall] = await Promise.allSettled([
    sql.query(`select category_id, type, value, basis, valid_from from aftersales_commission_rules`, []),
    sql.query(`select json from app_settings where key = $1`, ["cockpit_on_call"]),
  ]);
  if (rules.status === "rejected") console.error("help: commission rules unreadable", rules.reason instanceof Error ? rules.reason.message.slice(0, 120) : "error");
  if (onCall.status === "rejected") console.error("help: on call unreadable", onCall.reason instanceof Error ? onCall.reason.message.slice(0, 120) : "error");
  const onCallRow = onCall.status === "fulfilled" ? onCall.value[0] : undefined;
  return {
    commission: rules.status === "fulfilled" ? commissionLines(rules.value as CommissionRuleRow[], amsterdamDate(new Date())) : null,
    onCall: onCallRow ? parseOnCall(onCallRow.json) : null,
    // false: OS has no saved On Call list yet ("nog niet ingevuld"); null: could not be read.
    onCallSet: onCall.status === "fulfilled" ? !!(onCallRow && parseOnCall(onCallRow.json)) : null,
  };
}

export async function GET() {
  if (!cache || Date.now() - cache.at > TTL_MS) {
    try {
      cache = { at: Date.now(), data: await read() };
    } catch (e) {
      console.error("help: OS unreachable", e instanceof Error ? e.message.slice(0, 120) : "error");
      return NextResponse.json({ commission: null, onCall: null, onCallSet: null } satisfies HelpData, { headers: { "Cache-Control": "no-store" } });
    }
  }
  return NextResponse.json(cache.data, { headers: { "Cache-Control": "no-store" } });
}
