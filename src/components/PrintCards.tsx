"use client";

import { useEffect, useMemo, useState } from "react";
import QRCode from "qrcode";
import type { Product, Variant } from "@/lib/catalogue/types";
import { qrPayload } from "@/lib/scan";
import { useCatalogue } from "./useCatalogue";

// Print view: pick items and quantities, print an A4 sheet of care card fronts
// (85 x 55 mm, 2 x 5 per sheet). Each card: size large, Quinbook item name, QR code with
// "sherlocked:sku:<iSku>" and the bare iSku in large digits under it (what hosts type in
// "Code invoeren"; scanning is an extra).

type Row = { product: Product; variant: Variant; label: string };

function useQr(text: string) {
  const [svg, setSvg] = useState("");
  useEffect(() => {
    let live = true;
    // Medium error correction: still readable through cellophane with some glare.
    QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 0 }).then((s) => live && setSvg(s));
    return () => {
      live = false;
    };
  }, [text]);
  return svg;
}

function Card({ row }: { row: Row }) {
  const svg = useQr(qrPayload(row.variant.sku));
  return (
    <div className="card">
      <div className="card-l">
        {/* Sizes (M, XL) print huge; longer variants (Blue, One size) smaller so they fit next to the QR. */}
        <div className={`card-size ${(row.variant.size ?? "").length > 3 ? "long" : ""}`}>{row.variant.size ?? ""}</div>
        <div className="card-name">{row.label}</div>
        <div className="card-brand">SHERLOCKED</div>
      </div>
      <div className="card-qr">
        <div dangerouslySetInnerHTML={{ __html: svg }} />
        {/* The bare iSku: what hosts type in "Code invoeren". */}
        <div className="card-code">{row.variant.sku}</div>
      </div>
    </div>
  );
}

export default function PrintCards() {
  const { catalogue, loading, error, refresh } = useCatalogue();
  const [qty, setQty] = useState<Record<number, number>>({});

  const rows: Row[] = useMemo(
    () =>
      (catalogue?.products ?? [])
        .filter((p) => p.kind === "merch")
        .flatMap((p) => p.variants.map((v) => ({ product: p, variant: v, label: v.size ? `${p.name} | ${v.size}` : p.name }))),
    [catalogue],
  );
  const cards = rows.flatMap((r) => Array.from({ length: qty[r.variant.sku] ?? 0 }, () => r));
  const set = (sku: number, n: number) => setQty((q) => ({ ...q, [sku]: Math.max(0, Math.min(200, n)) }));

  return (
    <div className="printpage">
      <div className="noprint printui">
        <h1>Kaartjes printen</h1>
        <p className="note">
          Kies per artikel hoeveel kaartjes je nodig hebt en druk op Printen. A4, 10 kaartjes per vel (85 × 55 mm). De QR-code bevat de Quinbook-code
          van precies die maat. {catalogue ? `Catalogus: ${catalogue.source === "demo" ? "DEMO" : "Quinbook"}.` : ""}{" "}
          <button className="linkbtn" onClick={refresh} disabled={loading}>
            {loading ? "laden…" : "vernieuwen"}
          </button>
          {error ? ` Fout: ${error}` : ""}
        </p>
        {!rows.length && <p className="note">Geen shopartikelen in de catalogus.</p>}
        <div className="panel printlist">
          {rows.map((r) => (
            <div className="line" key={r.variant.sku}>
              <span>
                <b>{r.label}</b>
                <span className="sku">code {r.variant.sku}</span>
              </span>
              <span className="note">{r.variant.stock === null ? "" : `${Math.max(0, r.variant.stock)} op voorraad`}</span>
              <div className="qty">
                <button className="qb" aria-label="Minder" onClick={() => set(r.variant.sku, (qty[r.variant.sku] ?? 0) - 1)}>
                  −
                </button>
                <input
                  className="qtyin"
                  inputMode="numeric"
                  aria-label={`Aantal ${r.label}`}
                  value={qty[r.variant.sku] ?? 0}
                  onChange={(e) => set(r.variant.sku, Number(e.target.value.replace(/\D/g, "")) || 0)}
                />
                <button className="qb" aria-label="Meer" onClick={() => set(r.variant.sku, (qty[r.variant.sku] ?? 0) + 1)}>
                  +
                </button>
              </div>
              <button className="rm" onClick={() => set(r.variant.sku, Math.max(0, r.variant.stock ?? 0))}>
                = voorraad
              </button>
            </div>
          ))}
        </div>
        <div className="tot">
          <span className="note">
            {cards.length} kaartje{cards.length === 1 ? "" : "s"}, {Math.ceil(cards.length / 10)} vel
          </span>
          <button className="go" disabled={!cards.length} onClick={() => window.print()}>
            Printen
          </button>
        </div>
        <h2 style={{ marginTop: 28 }}>Voorbeeld</h2>
      </div>
      <div className="sheets">
        {Array.from({ length: Math.ceil(cards.length / 10) }, (_, i) => (
          <div className="sheet" key={i}>
            {cards.slice(i * 10, i * 10 + 10).map((r, j) => (
              <Card key={j} row={r} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
