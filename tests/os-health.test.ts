import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { checkOs, EXPECTED } from "@/lib/os-health";

function fakeDb(opts: { drop?: string; dropColumn?: [string, string]; deny?: [string, string]; mode?: string | null } = {}) {
  const seen: string[] = [];
  const q = async (text: string, params: unknown[] = []) => {
    seen.push(text);
    if (text === "select 1") return [{ "?column?": 1 }];
    if (text.startsWith("select to_regclass")) {
      const t = String(params[0]).replace("public.", "");
      return [{ reg: t === opts.drop ? null : t }];
    }
    if (text.includes("information_schema.columns")) {
      const t = String(params[0]);
      return EXPECTED[t].filter((c) => !(opts.dropColumn?.[0] === t && opts.dropColumn[1] === c)).map((c) => ({ column_name: c, is_nullable: c === "vat_rate_bps" ? "YES" : "NO" }));
    }
    if (text.includes("has_table_privilege")) {
      const t = String(params[0]).replace("public.", "");
      return [{ ok: !(opts.deny?.[0] === t && opts.deny[1] === params[1]) }];
    }
    if (text.includes("app_settings")) return opts.mode === undefined ? [{ mode: "recent" }] : opts.mode === null ? [] : [{ mode: opts.mode }];
    throw new Error(`unexpected query ${text}`);
  };
  return { q, seen };
}

describe("OS read-only health check", () => {
  it("all good", async () => {
    const { q, seen } = fakeDb();
    const r = await checkOs(q);
    expect(r.ok).toBe(true);
    expect(r.hostListMode).toBe("recent");
    expect(r.vatRateNullable).toBe(true);
    expect(seen.every((s) => /^select /i.test(s))).toBe(true); // reads only
  });
  it("reports a missing table, column or privilege by name", async () => {
    expect((await checkOs(fakeDb({ drop: "aftersales_app_sessions" }).q)).tables.aftersales_app_sessions.exists).toBe(false);
    const col = await checkOs(fakeDb({ dropColumn: ["aftersales_sale_lines", "vat_rate_bps"] }).q);
    expect([col.ok, col.tables.aftersales_sale_lines.missingColumns]).toEqual([false, ["vat_rate_bps"]]);
    const priv = await checkOs(fakeDb({ deny: ["aftersales_app_sessions", "DELETE"] }).q);
    expect([priv.ok, priv.tables.aftersales_app_sessions.missingPrivileges]).toEqual([false, ["DELETE"]]);
  });
  it("host list setting: missing row is null, odd value is not echoed", async () => {
    expect((await checkOs(fakeDb({ mode: null }).q)).hostListMode).toBeNull();
    expect((await checkOs(fakeDb({ mode: "<script>" }).q)).hostListMode).toBe("unknown value");
  });
});
