// SumUp answers 422 READER_OFFLINE when the Solo is off, asleep or out of battery, and
// READER_BUSY when a checkout is still open on it (Rik's EUR 1 test, 2026-12-15). Both deserve a plain
// message on the tablet instead of "Afrekenen lukt niet".

export type ReaderErrorCode = "reader_offline" | "reader_busy";

export function readerErrorCode(e: unknown): ReaderErrorCode | null {
  const type = (e as { type?: unknown } | null)?.type;
  const text = typeof type === "string" ? type : e instanceof Error ? e.message : "";
  if (/\bREADER_OFFLINE\b/.test(text)) return "reader_offline";
  if (/\bREADER_BUSY\b/.test(text)) return "reader_busy";
  return null;
}
