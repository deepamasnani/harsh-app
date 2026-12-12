// @ts-nocheck
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { api } from "@/lib/api";
import SignaturePad from "@/components/SignaturePad";
import StatusBadge from "@/components/StatusBadge";
import AuthImg from "@/components/AuthImg";
import { inr, qty } from "@/lib/utils";
import { toWaNumber } from "@/lib/phone";
import { openWhatsAppBill, whatsappBillUrl } from "@/lib/whatsapp";

export default function ReceiptDetail() {
  const { id } = useParams();
  const nav = useRouter();
  const [inv, setInv] = useState<any>(null);
  const [mode, setMode] = useState<any>(null);
  const [sig, setSig] = useState<any>(null);
  const [cashNow, setCashNow] = useState("");
  const [method, setMethod] = useState("cash");
  const [waPhone, setWaPhone] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);

  async function load() {
    setInv(await api(`/api/invoices/${id}`));
  }

  useEffect(() => {
    load().catch((e) => setErr(e.message));
  }, [id]);

  useEffect(() => {
    document.body.classList.toggle("signing", mode === "credit");
    return () => document.body.classList.remove("signing");
  }, [mode]);

  useEffect(() => {
    if (inv?.customer_phone) setWaPhone((cur) => cur || inv.customer_phone);
  }, [inv?.customer_phone]);

  const wallet = Number(inv?.advance_balance) || 0;
  const afterAdvance = inv ? Math.max(0, Number(inv.total) - wallet) : 0;
  const cash = Number(cashNow) || 0;
  const creditDue = Math.max(0, afterAdvance - cash);

  function sendBillOnWhatsApp(bill) {
    const url = whatsappBillUrl(bill.customer_phone || waPhone, bill);
    if (!url) return false;
    return openWhatsAppBill(url);
  }

  async function deliver(payment, payMethod = "cash") {
    setErr("");
    const part = payment === "credit" ? cash : Number(inv.total);
    if (payment === "credit" && creditDue > 0 && !sig) {
      setErr("Ask the customer to sign for the remaining credit");
      return;
    }
    if (payment === "credit" && cash > Number(inv.total) + 0.001) {
      setErr("Part payment cannot be more than the bill");
      return;
    }
    const phone = waPhone.trim() || inv.customer_phone || "";
    const wantWhatsApp = payment === "credit" && creditDue > 0;
    if (wantWhatsApp && !toWaNumber(phone)) {
      setErr("Enter the party's WhatsApp number to send this signed bill");
      return;
    }
    const popup = wantWhatsApp || toWaNumber(phone) ? window.open("about:blank", "wa-bill") : null;
    setBusy(true);
    try {
      const next = await api(`/api/invoices/${id}/deliver`, {
        method: "POST",
        body: {
          payment: creditDue <= 0 ? "paid" : payment,
          signature: payment === "credit" && creditDue > 0 ? sig : null,
          amount_paid: part,
          method: payMethod,
          phone,
        },
      });
      setInv(next);
      setMode(null);
      const wa = whatsappBillUrl(next.customer_phone || phone, next);
      if (wa) {
        if (popup && !popup.closed) popup.location.replace(wa);
        else window.location.assign(wa);
      } else {
        popup?.close();
      }
      nav.push(next.customer_key ? `/staff/customer/${encodeURIComponent(next.customer_key)}` : "/staff");
    } catch (ex) {
      popup?.close();
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  if (err && !inv) return <p className="text-red-700">{err}</p>;
  if (!inv) return <p className="text-stone-500">Loading receipt…</p>;

  const pending = inv.status === "pending";
  const folderTo = inv.customer_key ? `/staff/customer/${encodeURIComponent(inv.customer_key)}` : "/staff";

  return (
    <div>
      <Link href={folderTo} className="text-sm underline">
        Back to folder
      </Link>
      <div className="flex items-start justify-between gap-3 mt-3">
        <div>
          <p className="font-mono text-xs text-stone-500">{inv.number}</p>
          <h1 className="font-display text-3xl leading-tight mt-1">{inv.customer_name}</h1>
          <p className="text-stone-500 text-sm mt-1">
            {inv.customer_shop && inv.customer_shop !== inv.customer_name ? `${inv.customer_shop} · ` : ""}
            {inv.customer_phone || "No phone"}
          </p>
        </div>
        <StatusBadge status={inv.status} />
      </div>

      <ul className="mt-5 rounded-2xl bg-white border border-stone-200 divide-y">
        {inv.items?.map((it) => (
          <li key={it.id} className="px-4 py-3 flex justify-between gap-3">
            <div>
              <p className="font-medium">{it.name}</p>
              <p className="text-xs text-stone-500">{qty(it.quantity, it.unit)}</p>
            </div>
            <p>{inr(it.line_total)}</p>
          </li>
        ))}
      </ul>
      <p className="text-right font-display text-3xl mt-3">{inr(inv.total)}</p>
      {inv.amount_paid > 0 && (
        <p className="text-right text-sm text-stone-600">Collected {inr(inv.amount_paid)}</p>
      )}

      {inv.payments?.length > 0 && (
        <ul className="mt-3 text-sm text-stone-600 space-y-1">
          {inv.payments.map((p) => (
            <li key={p.id}>
              {p.kind === "advance" ? "Advance" : p.kind === "delivery" ? "On delivery" : "Later"}
              {p.kind === "advance" ? "" : p.method === "upi" ? " · UPI" : " · Cash"} · {inr(p.amount)}
            </li>
          ))}
        </ul>
      )}

      {inv.signature_url && (
        <div className="mt-4">
          <p className="text-xs uppercase tracking-widest text-stone-500 mb-1">Credit signature</p>
          <AuthImg src={inv.signature_url} alt="Signature" className="w-full rounded-xl border bg-white" />
        </div>
      )}

      {pending && mode === null && (
        <div className="mt-6 space-y-3">
          {wallet > 0 && (
            <p className="rounded-2xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900">
              {inr(wallet)} party advance will be used first
              {afterAdvance > 0 ? `. Remaining ${inr(afterAdvance)}.` : ". This bill is covered."}
            </p>
          )}
          {afterAdvance > 0 ? (
            <>
              <button
                onClick={() => deliver("paid", "cash")}
                disabled={busy}
                className="w-full rounded-2xl bg-emerald-700 text-white py-4 text-lg font-semibold disabled:opacity-60"
              >
                {busy ? "Saving…" : wallet > 0 ? `Collected remaining cash ${inr(afterAdvance)}` : "Collected full cash"}
              </button>
              <button
                onClick={() => deliver("paid", "upi")}
                disabled={busy}
                className="w-full rounded-2xl bg-sky-700 text-white py-4 text-lg font-semibold disabled:opacity-60"
              >
                {busy ? "Saving…" : wallet > 0 ? `Collected remaining UPI ${inr(afterAdvance)}` : "Collected full UPI"}
              </button>
            </>
          ) : (
            <button
              onClick={() => deliver("paid", "cash")}
              disabled={busy}
              className="w-full rounded-2xl bg-emerald-700 text-white py-4 text-lg font-semibold disabled:opacity-60"
            >
              {busy ? "Saving…" : "Use advance — mark paid"}
            </button>
          )}
          <button
            onClick={() => setMode("credit")}
            className="w-full rounded-2xl bg-ink text-white py-4 text-lg font-semibold"
          >
            Part payment / credit
          </button>
        </div>
      )}

      {pending && mode === "credit" && (
        <div className="sign-sheet fixed inset-0 z-50 bg-paper flex flex-col">
          <div className="px-4 pt-3 pb-2 flex items-center justify-between">
            <button onClick={() => setMode(null)} className="text-sm underline">
              Back
            </button>
            <p className="text-xs tracking-widest uppercase text-stone-500">{inv.number}</p>
          </div>
          <div className="px-4 flex-1 flex flex-col min-h-0 overflow-y-auto">
            <h2 className="font-display text-2xl">Part payment</h2>
            <p className="text-stone-600 text-sm mt-1">
              Bill {inr(inv.total)}
              {wallet > 0 ? ` · advance ${inr(Math.min(wallet, Number(inv.total)))} used first` : ""}. Enter amount taken now — the rest is credit.
            </p>
            <div className="flex gap-1 mt-3">
              <button
                type="button"
                onClick={() => setMethod("cash")}
                className={`flex-1 rounded-xl py-2 text-sm font-semibold ${method === "cash" ? "bg-ink text-white" : "bg-white border border-stone-300"}`}
              >
                Cash
              </button>
              <button
                type="button"
                onClick={() => setMethod("upi")}
                className={`flex-1 rounded-xl py-2 text-sm font-semibold ${method === "upi" ? "bg-ink text-white" : "bg-white border border-stone-300"}`}
              >
                UPI
              </button>
            </div>
            <label className="block mt-3 text-xs text-stone-500">{method === "upi" ? "UPI collected now" : "Cash collected now"}</label>
            <input
              inputMode="decimal"
              value={cashNow}
              onChange={(e) => setCashNow(e.target.value)}
              placeholder="0 if nothing today"
              className="w-full rounded-xl border-2 border-ink bg-white px-3 py-3 outline-none mt-1"
            />
            <p className="mt-2 font-semibold text-orange-900">
              Credit to sign: {inr(creditDue)}
            </p>
            {creditDue > 0 ? (
              <>
                <p className="text-sm text-stone-600 mt-4 mb-2">Hand the phone to the customer for the remaining amount.</p>
                <SignaturePad onChange={setSig} />
                <label className="block mt-4 text-xs text-stone-500">WhatsApp number</label>
                <input
                  inputMode="tel"
                  value={waPhone}
                  onChange={(e) => setWaPhone(e.target.value)}
                  placeholder="10-digit mobile"
                  className="w-full rounded-xl border-2 border-ink bg-white px-3 py-3 outline-none mt-1"
                />
                <p className="text-xs text-stone-500 mt-1">After they sign, this bill opens on their WhatsApp.</p>
              </>
            ) : (
              <p className="text-sm text-emerald-800 mt-4">That covers the whole bill — no signature needed.</p>
            )}
            {err && <p className="text-red-700 text-sm mt-2">{err}</p>}
            <button
              onClick={() => deliver("credit", method)}
              disabled={busy || (creditDue > 0 && !sig)}
              className="mt-4 mb-4 w-full rounded-2xl bg-brass-600 text-white py-4 text-lg font-semibold disabled:opacity-50"
            >
              {busy ? "Saving…" : creditDue > 0 ? "Save & send WhatsApp" : "Save as paid"}
            </button>
          </div>
        </div>
      )}

      {!pending && (
        <div className="mt-6 space-y-3">
          {whatsappBillUrl(inv.customer_phone || waPhone, inv) ? (
            <button
              type="button"
              onClick={() => sendBillOnWhatsApp(inv)}
              className="w-full rounded-2xl bg-emerald-700 text-white py-4 text-lg font-semibold"
            >
              Send bill on WhatsApp
            </button>
          ) : null}
          <Link href={`/print/${inv.id}`} className="block text-center underline">
            Open printable copy
          </Link>
        </div>
      )}
    </div>
  );
}
