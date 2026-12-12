// @ts-nocheck
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { inr, qty, when } from "@/lib/utils";
import { useAuth } from "@/components/AuthProvider";
import AuthImg from "@/components/AuthImg";
import BillActions from "@/components/BillActions";
import { saveOrShareFile } from "@/lib/share-file";
import { paymentLineLabel } from "@/lib/pay-method";
import { openWhatsAppBill, whatsappBillUrl } from "@/lib/whatsapp";

export default function InvoicePrint() {
  const { id } = useParams();
  const nav = useRouter();
  const { user } = useAuth();
  const [inv, setInv] = useState<any>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api(`/api/invoices/${id}`).then(setInv).catch((e) => setErr(e.message));
  }, [id]);

  if (err) return <p className="p-6 text-red-700">{err}</p>;
  if (!inv) return <p className="p-6 text-stone-500">Loading bill…</p>;

  const shop = inv.shop || {};
  const back = user?.role === "staff"
    ? (inv.customer_key ? `/staff/customer/${encodeURIComponent(inv.customer_key)}` : `/staff/receipt/${inv.id}`)
    : (inv.customer_key ? `/invoices/customer/${encodeURIComponent(inv.customer_key)}` : "/invoices");

  return (
    <div className="min-h-screen bg-paper">
      <div className="app-header no-print sticky top-0 z-20 border-b border-slate-200 bg-white">
        <div className="max-w-2xl mx-auto px-4 pb-3 flex items-center justify-between">
        <Link href={back} className="text-sm underline">
          Back
        </Link>
        <div className="flex gap-2">
          {whatsappBillUrl(inv.customer_phone, inv) ? (
            <button
              type="button"
              onClick={() => {
                setErr("");
                if (!openWhatsAppBill(whatsappBillUrl(inv.customer_phone, inv))) {
                  setErr("Could not open WhatsApp");
                }
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold"
            >
              WhatsApp
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => {
              setErr("");
              window.print();
            }}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold"
          >
            Print 80mm
          </button>
          <button
            onClick={async () => {
              setErr("");
              setSaving(true);
              try {
                if (inv.pdf_url) {
                  await saveOrShareFile(inv.pdf_url, `${inv.number}.pdf`, "application/pdf");
                } else {
                  window.print();
                }
              } catch (e: any) {
                try {
                  window.print();
                } catch {
                  setErr(e.message || "Could not save the bill");
                }
              } finally {
                setSaving(false);
              }
            }}
            className="rounded-xl bg-brass-600 text-white px-4 py-2 text-sm font-semibold"
          >
            {saving ? "Preparing…" : "Save / Print"}
          </button>
        </div>
        </div>
        {user?.role === "admin" && (
          <div className="max-w-2xl mx-auto px-4 pb-3">
            <BillActions
              invoice={inv}
              showView={false}
              onDone={() => api(`/api/invoices/${id}`).then(setInv).catch((e) => setErr(e.message))}
              onDeleted={() => nav.push(back)}
            />
          </div>
        )}
      </div>

      <article className="print-sheet max-w-2xl mx-auto bg-white shadow-sheet mx-4 mt-4 mb-10 p-6 sm:p-10 text-ink">
        <header className="flex justify-between gap-4 border-b-2 border-ink pb-4">
          <div>
            <p className="font-display text-3xl">{shop.name}</p>
            <p className="text-xs tracking-widest uppercase text-stone-500 mt-1">{shop.tagline}</p>
            <p className="text-sm text-stone-600 mt-2">
              {shop.address}
              <br />
              {shop.phone}
              {shop.gstin ? <><br />GSTIN {shop.gstin}</> : null}
            </p>
          </div>
          <div className="text-right">
            <p className="text-xs uppercase tracking-widest text-stone-500">Invoice</p>
            <p className="font-mono font-semibold">{inv.number}</p>
            <p className="text-sm text-stone-500 mt-1">{when(inv.created_at)}</p>
            <p className="text-sm mt-2 capitalize">{inv.status === "pending" ? "With staff" : inv.status}</p>
          </div>
        </header>

        <section className="grid grid-cols-2 gap-4 py-4 text-sm">
          <div>
            <p className="text-[10px] uppercase tracking-widest text-stone-500">Bill to</p>
            <p className="font-semibold text-lg">{inv.customer_name}</p>
            {inv.customer_shop && inv.customer_shop !== inv.customer_name && (
              <p>{inv.customer_shop}</p>
            )}
            {inv.customer_phone && <p>{inv.customer_phone}</p>}
          </div>
          {inv.notes && (
            <div>
              <p className="text-[10px] uppercase tracking-widest text-stone-500">Notes</p>
              <p>{inv.notes}</p>
            </div>
          )}
        </section>

        <table className="w-full text-sm">
          <thead>
            <tr className="border-y border-ink text-left">
              <th className="py-2 font-medium">Item</th>
              <th className="py-2 font-medium text-right">Qty</th>
              <th className="py-2 font-medium text-right">Rate</th>
              <th className="py-2 font-medium text-right">Amount</th>
            </tr>
          </thead>
          <tbody>
            {inv.items?.map((it) => (
              <tr key={it.id} className="border-b border-stone-200">
                <td className="py-2">
                  <span className="font-medium">{it.name}</span>
                  <span className="block text-[11px] text-stone-500">{it.sku}</span>
                </td>
                <td className="py-2 text-right whitespace-nowrap">{qty(it.quantity, it.unit)}</td>
                <td className="py-2 text-right">{inr(it.unit_price)}</td>
                <td className="py-2 text-right">{inr(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="flex justify-end pt-4">
          <div className="w-56 space-y-1 text-sm">
            <div className="flex justify-between">
              <span>Total</span>
              <span className="font-semibold text-lg">{inr(inv.total)}</span>
            </div>
            {inv.amount_paid > 0 && (
              <div className="flex justify-between text-stone-600">
                <span>Received</span>
                <span>{inr(inv.amount_paid)}</span>
              </div>
            )}
            {inv.balance > 0 && inv.status === "credit" && (
              <div className="flex justify-between text-orange-900 font-semibold">
                <span>Balance due</span>
                <span>{inr(inv.balance)}</span>
              </div>
            )}
            <p className="text-[11px] text-stone-500 mt-2 italic">{inv.amount_words}</p>
          </div>
        </div>

        <section className="mt-8 grid sm:grid-cols-2 gap-6 items-end">
          <div className="min-h-[90px] border-t border-stone-300 pt-2">
            <p className="text-[10px] uppercase tracking-widest text-stone-500">Customer signature (credit)</p>
            {inv.signature_url ? (
              <AuthImg src={inv.signature_url} alt="Signature" className="h-20 object-contain mt-2 bg-paper" />
            ) : (
              <p className="text-sm text-stone-400 mt-6">No signature</p>
            )}
          </div>
          <div className="text-right text-xs text-stone-500">
            {inv.payments?.length > 0 && (
              <div className="mb-2 text-left">
                {inv.payments.map((p) => (
                  <p key={p.id}>
                    {paymentLineLabel(p.kind, p.method)} {inr(p.amount)}
                  </p>
                ))}
              </div>
            )}
            {inv.delivered_at && <p>Delivered {when(inv.delivered_at)}</p>}
            {inv.settled_at && <p>Settled {when(inv.settled_at)}</p>}
            <p className="mt-3">Goods once sold are subject to shop terms.</p>
          </div>
        </section>
      </article>

      <article className="receipt-slip hidden px-1 py-2 text-ink">
        <header className="text-center">
          <p className="font-bold text-base leading-tight">{shop.name}</p>
          {shop.tagline && <p className="text-[10px] mt-0.5">{shop.tagline}</p>}
          {shop.address && <p className="text-[10px] mt-0.5">{shop.address}</p>}
          {shop.phone && <p className="text-[10px]">{shop.phone}</p>}
          {shop.gstin && <p className="text-[10px]">GSTIN {shop.gstin}</p>}
        </header>
        <p className="border-t border-dashed border-black mt-2 pt-1 text-[11px]">
          {inv.number}
          <span className="float-right">{when(inv.created_at)}</span>
        </p>
        <p className="font-semibold leading-snug mt-1">{inv.customer_name}</p>
        {inv.customer_shop && inv.customer_shop !== inv.customer_name && (
          <p className="text-[11px]">{inv.customer_shop}</p>
        )}
        {inv.customer_phone && <p className="text-[11px]">{inv.customer_phone}</p>}
        {inv.notes && <p className="text-[11px] mt-1">{inv.notes}</p>}

        <table className="w-full mt-2 text-[11px]">
          <thead>
            <tr className="border-y border-dashed border-black">
              <th className="py-1 text-left font-semibold">Item</th>
              <th className="py-1 text-right font-semibold">Amt</th>
            </tr>
          </thead>
          <tbody>
            {inv.items?.map((it) => (
              <tr key={it.id}>
                <td className="py-1 pr-2 align-top">
                  <span className="font-medium">{it.name}</span>
                  <span className="block text-[10px]">
                    {qty(it.quantity, it.unit)} × {inr(it.unit_price)}
                  </span>
                </td>
                <td className="py-1 text-right align-top whitespace-nowrap">{inr(it.line_total)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="border-t border-dashed border-black mt-1 pt-1 text-[12px]">
          <p className="flex justify-between font-bold">
            <span>TOTAL</span>
            <span>{inr(inv.total)}</span>
          </p>
          {inv.amount_paid > 0 && (
            <p className="flex justify-between">
              <span>Received</span>
              <span>{inr(inv.amount_paid)}</span>
            </p>
          )}
          {inv.balance > 0 && inv.status === "credit" && (
            <p className="flex justify-between font-bold">
              <span>Due</span>
              <span>{inr(inv.balance)}</span>
            </p>
          )}
        </div>

        {inv.payments?.length > 0 && (
          <div className="mt-1 text-[10px]">
            {inv.payments.map((p) => (
              <p key={p.id}>
                {paymentLineLabel(p.kind, p.method)} {inr(p.amount)}
              </p>
            ))}
          </div>
        )}

        {inv.signature_url && (
          <div className="mt-2 border-t border-dashed border-black pt-1">
            <p className="text-[10px]">Customer sign</p>
            <AuthImg src={inv.signature_url} alt="Signature" className="h-12 object-contain mt-1" />
          </div>
        )}

        <p className="text-center text-[10px] mt-2">
          {inv.status === "pending" ? "With staff" : inv.status}
          {inv.delivered_at ? ` · ${when(inv.delivered_at)}` : ""}
        </p>
        <p className="text-center text-[10px] mt-1">Thank you</p>
      </article>
    </div>
  );
}
