// QR codes on the care cards that ship with every shop item (packed in cellophane).
// Payload: "sherlocked:sku:<Quinbook iSku>". The scanner also accepts a bare iSku and
// "sku:<n>", so a card printed by another tool still works.

export const QR_PREFIX = "sherlocked:sku:";

export function qrPayload(sku: number): string {
  return `${QR_PREFIX}${sku}`;
}

/** Scanned text -> Quinbook iSku, or null if it is not one of our codes. */
export function parseScanCode(text: string): number | null {
  const t = text.trim();
  const m = t.match(/^(?:sherlocked:)?sku:(\d{1,9})$/i) ?? t.match(/^(\d{1,9})$/);
  if (!m) return null;
  const n = Number(m[1]);
  return n > 0 ? n : null;
}
