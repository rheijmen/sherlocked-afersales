"use client";

import { useEffect, useRef, useState } from "react";
import { useL } from "@/lib/ui-lang";

// "Factuur mailen naar..." (Rik, 2026-12-16; INVOICE_EMAIL_ENABLED). Three pieces:
// - InvoiceFields: optional block in the cart (email required once opened; company, VAT id, address optional)
// - InvoiceStatus: the paid screen line, polling the sale until the invoice is sent or failed
// - OpenInvoices: after login, this host's invoices that were not sent yet (option a, no cron)

export type InvoiceForm = { email: string; companyName: string; vatId: string; address: string; zip: string; city: string; country: string };
export type PublicInvoice = { status: "pending" | "sent" | "failed"; to: string; canRetry: boolean; error: string | null };

export const emptyInvoice = (): InvoiceForm => ({ email: "", companyName: "", vatId: "", address: "", zip: "", city: "", country: "NL" });
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const invoiceEmailOk = (f: InvoiceForm) => EMAIL_RE.test(f.email.trim());

/** What goes to POST /api/sales (only filled fields; the country only with an address). */
export function invoiceBody(f: InvoiceForm) {
  const t = (v: string) => v.trim() || undefined;
  const hasAddress = !!(t(f.address) || t(f.zip) || t(f.city));
  return { email: f.email.trim(), companyName: t(f.companyName), vatId: t(f.vatId), address: t(f.address), zip: t(f.zip), city: t(f.city), country: hasAddress ? t(f.country) : undefined };
}

export function InvoiceFields(props: { value: InvoiceForm | null; onChange: (v: InvoiceForm | null) => void }) {
  const L = useL();
  const v = props.value;
  if (!v)
    return (
      <button className="ghost invoiceopen" onClick={() => props.onChange(emptyInvoice())}>
        {L("Factuur mailen naar…", "Email invoice to…")}
      </button>
    );
  const set = (k: keyof InvoiceForm) => (e: React.ChangeEvent<HTMLInputElement>) => props.onChange({ ...v, [k]: e.target.value });
  const bad = v.email.trim() !== "" && !invoiceEmailOk(v);
  return (
    <div className="invoicebox">
      <div className="invoicehead">
        <b>{L("Factuur mailen naar", "Email invoice to")}</b>
        <button className="linkbtn" onClick={() => props.onChange(null)}>
          {L("Geen factuur", "No invoice")}
        </button>
      </div>
      <input type="email" inputMode="email" autoComplete="off" placeholder={L("E-mailadres (verplicht)", "Email address (required)")} value={v.email} onChange={set("email")} aria-invalid={bad} />
      {bad && <p className="note bad">{L("Dit e-mailadres klopt niet.", "This email address is not valid.")}</p>}
      <p className="note">{L("Optioneel, komt op de factuur:", "Optional, printed on the invoice:")}</p>
      <div className="invoicegrid">
        <input type="text" placeholder={L("Bedrijfsnaam", "Company name")} value={v.companyName} onChange={set("companyName")} maxLength={100} />
        <input type="text" placeholder={L("Btw-nummer", "VAT number")} value={v.vatId} onChange={set("vatId")} maxLength={20} autoCapitalize="characters" />
        <input type="text" className="wide" placeholder={L("Adres", "Address")} value={v.address} onChange={set("address")} maxLength={100} />
        <input type="text" placeholder={L("Postcode", "Postcode")} value={v.zip} onChange={set("zip")} maxLength={12} autoCapitalize="characters" />
        <input type="text" placeholder={L("Plaats", "City")} value={v.city} onChange={set("city")} maxLength={60} />
        <input type="text" placeholder={L("Land (NL)", "Country (NL)")} value={v.country} onChange={set("country")} maxLength={2} autoCapitalize="characters" />
      </div>
    </div>
  );
}

/** Company fields only; the email comes from the chosen guest (CART_GUEST_REQUIRED). */
export function invoiceCompanyBody(f: InvoiceForm) {
  const b = invoiceBody({ ...f, email: "" });
  const { email: _drop, ...rest } = b;
  void _drop;
  return Object.values(rest).some((x) => x) ? rest : undefined;
}

export function CompanyFields(props: { value: InvoiceForm; onChange: (v: InvoiceForm | null) => void; to?: string }) {
  const L = useL();
  const v = props.value;
  const set = (k: keyof InvoiceForm) => (e: React.ChangeEvent<HTMLInputElement>) => props.onChange({ ...v, [k]: e.target.value });
  return (
    <div className="invoicebox">
      <div className="invoicehead">
        <b>{L("Factuurgegevens", "Invoice details")}</b>
        <button className="linkbtn" onClick={() => props.onChange(null)}>
          {L("Zonder factuurgegevens", "Without invoice details")}
        </button>
      </div>
      {props.to && <p className="note">{L(`Factuur gaat naar ${props.to}`, `Invoice goes to ${props.to}`)}</p>}
      <div className="invoicegrid">
        <input type="text" placeholder={L("Bedrijfsnaam", "Company name")} value={v.companyName} onChange={set("companyName")} maxLength={100} />
        <input type="text" placeholder={L("Btw-nummer", "VAT number")} value={v.vatId} onChange={set("vatId")} maxLength={20} autoCapitalize="characters" />
        <input type="text" className="wide" placeholder={L("Adres", "Address")} value={v.address} onChange={set("address")} maxLength={100} />
        <input type="text" placeholder={L("Postcode", "Postcode")} value={v.zip} onChange={set("zip")} maxLength={12} autoCapitalize="characters" />
        <input type="text" placeholder={L("Plaats", "City")} value={v.city} onChange={set("city")} maxLength={60} />
        <input type="text" placeholder={L("Land (NL)", "Country (NL)")} value={v.country} onChange={set("country")} maxLength={2} autoCapitalize="characters" />
      </div>
    </div>
  );
}

/** One line on the paid screen. Polls the sale while the invoice is pending; offers a retry when it failed. */
export function InvoiceStatus(props: { saleId: string; hostId: string; initial: PublicInvoice; onStatus?: (s: PublicInvoice["status"]) => void }) {
  const L = useL();
  const [inv, setInv] = useState<PublicInvoice>(props.initial);
  const onStatus = props.onStatus;
  useEffect(() => {
    onStatus?.(inv.status);
  }, [inv.status, onStatus]);
  const [busy, setBusy] = useState(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (inv.status !== "pending") return;
    const t = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/sales/${props.saleId}`, { cache: "no-store" });
        const d = (await res.json()) as { sale?: { invoice?: PublicInvoice | null } };
        if (alive.current && d.sale?.invoice) setInv({ ...d.sale.invoice });
        else if (alive.current) setInv({ ...inv }); // poll again
      } catch {
        if (alive.current) setInv({ ...inv });
      }
    }, 2500);
    return () => window.clearTimeout(t);
  }, [inv, props.saleId]);
  async function retry() {
    setBusy(true);
    try {
      const res = await fetch(`/api/sales/${props.saleId}/invoice`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ hostId: props.hostId }) });
      const d = (await res.json()) as { sale?: { invoice?: PublicInvoice | null } };
      if (d.sale?.invoice) setInv(d.sale.invoice);
      else setInv({ ...inv, canRetry: false });
    } catch {
      /* stays failed; the button is still there */
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`invoiceline ${inv.status}`} role="status">
      {inv.status === "pending" && <span>{L("Factuur wordt verstuurd…", "Sending invoice…")}</span>}
      {inv.status === "sent" && <span>{L(`Factuur verstuurd naar ${inv.to}`, `Invoice sent to ${inv.to}`)}</span>}
      {inv.status === "failed" && (
        <>
          <span>{L("Factuur niet verstuurd.", "Invoice not sent.")}</span>
          {inv.canRetry ? (
            <button className="ghost small" disabled={busy} onClick={() => void retry()}>
              {busy ? L("Versturen…", "Sending…") : L("Opnieuw versturen", "Send again")}
            </button>
          ) : (
            <span>{L("Meld het de manager.", "Tell the manager.")}</span>
          )}
        </>
      )}
    </div>
  );
}

type OpenRow = { saleId: string; orderNumber: string | null; createdAt: string; totalCents: number; invoice: PublicInvoice | null };

/** After login: invoices of this host that were not sent (the host left the paid screen too early, or it failed). */
export function OpenInvoices(props: { hostId: string }) {
  const L = useL();
  const [rows, setRows] = useState<OpenRow[]>([]);
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    let off = false;
    fetch(`/api/invoices/open?hostId=${encodeURIComponent(props.hostId)}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { invoices: [] }))
      .then((d: { invoices?: OpenRow[] }) => !off && setRows((d.invoices ?? []).filter((x) => x.invoice)))
      .catch(() => {});
    return () => {
      off = true;
    };
  }, [props.hostId]);
  if (hidden || !rows.length) return null;
  return (
    <div className="panel warn openinvoices" role="alert">
      <div className="invoicehead">
        <b>{L("Factuur nog niet verstuurd", "Invoice not sent yet")}</b>
        <button className="linkbtn" onClick={() => setHidden(true)}>
          {L("Later", "Later")}
        </button>
      </div>
      {rows.map((r) => (
        <div className="openinvoice" key={r.saleId}>
          <span>
            {new Date(r.createdAt).toLocaleString("nl-NL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Amsterdam" })}
            {r.orderNumber ? ` · ${r.orderNumber}` : ""}
          </span>
          <InvoiceStatus saleId={r.saleId} hostId={props.hostId} initial={r.invoice!.status === "pending" ? { ...r.invoice!, status: "failed", canRetry: true } : r.invoice!} />
        </div>
      ))}
    </div>
  );
}
