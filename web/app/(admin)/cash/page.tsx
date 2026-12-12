"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "@/lib/api";
import { inr, when } from "@/lib/utils";
import { cashReceiptKind } from "@/lib/pay-method";

type Receipt = {
  id: string | number;
  amount: number;
  kind: string;
  method?: string;
  created_at: string;
  invoice_id: number | null;
  invoice_number: string;
  customer_name: string;
  customer_id?: number | null;
};

type DayRow = { date: string; label: string; total: number; upi?: number; count: number };

type CashData = {
  date: string;
  date_label: string;
  total: number;
  count: number;
  upi_total: number;
  upi_count: number;
  receipts: Receipt[];
  upi_receipts: Receipt[];
  days: DayRow[];
};

export default function CashReceivedPage() {
  const [date, setDate] = useState("");
  const [data, setData] = useState<CashData | null>(null);
  const [err, setErr] = useState("");

  useEffect(() => {
    const path = date ? `/api/cash-received?date=${encodeURIComponent(date)}` : "/api/cash-received";
    api(path)
      .then((d: CashData) => {
        setData(d);
        setDate((cur) => cur || d.date);
      })
      .catch((e: Error) => setErr(e.message));
  }, [date]);

  if (err) return <p className="text-red-700">{err}</p>;
  if (!data) return <p className="text-slate-500">Loading cash received…</p>;

  return (
    <div>
      <h1 className="text-2xl font-semibold tracking-tight">Cash received</h1>
      <p className="text-slate-500 text-sm mt-1 mb-4">
        Cash and UPI are counted separately. Party advance received today is included. Applying advance to a later bill is not new cash.
      </p>

      <label className="text-xs font-medium text-slate-500">Date</label>
      <input
        type="date"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className="mt-1 mb-4 w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 outline-none"
      />

      <div className="grid grid-cols-2 gap-3">
        <div className="rounded-3xl bg-white border border-slate-200 p-4">
          <p className="text-xs text-slate-500">Cash · {data.date_label}</p>
          <p className="text-2xl font-semibold mt-1 tracking-tight">{inr(data.total)}</p>
          <p className="text-sm text-slate-500 mt-1">
            {data.count} {data.count === 1 ? "receipt" : "receipts"}
          </p>
        </div>
        <div className="rounded-3xl bg-white border border-slate-200 p-4">
          <p className="text-xs text-slate-500">UPI · {data.date_label}</p>
          <p className="text-2xl font-semibold mt-1 tracking-tight">{inr(data.upi_total || 0)}</p>
          <p className="text-sm text-slate-500 mt-1">
            {data.upi_count || 0} {(data.upi_count || 0) === 1 ? "receipt" : "receipts"}
          </p>
        </div>
      </div>

      <h2 className="text-sm font-semibold mt-6 mb-2">By day</h2>
      <div className="rounded-3xl bg-white border border-slate-200 divide-y">
        {data.days.map((d) => (
          <button
            key={d.date}
            type="button"
            onClick={() => setDate(d.date)}
            className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 ${
              d.date === data.date ? "bg-slate-50" : ""
            }`}
          >
            <span>
              <span className="font-medium">{d.label}</span>
              <span className="text-xs text-slate-500 ml-2">
                {d.count} {d.count === 1 ? "receipt" : "receipts"}
              </span>
            </span>
            <span className="text-right">
              <span className="font-semibold tabular-nums">{inr(d.total)}</span>
              {d.upi ? <span className="block text-xs text-slate-500">UPI {inr(d.upi)}</span> : null}
            </span>
          </button>
        ))}
        {!data.days.length && <p className="px-4 py-3 text-sm text-slate-500">No cash receipts yet.</p>}
      </div>

      <h2 className="text-sm font-semibold mt-6 mb-2">Receipts on {data.date_label}</h2>
      <div className="space-y-2">
        {data.receipts.map((r) => (
          <Link
            key={r.id}
            href={r.invoice_id ? `/print/${r.invoice_id}` : r.customer_id ? `/customers/${r.customer_id}` : "/cash"}
            className="block rounded-2xl bg-white border border-slate-200 px-4 py-3"
          >
            <div className="flex justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium leading-snug">{r.customer_name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {r.invoice_number} · Cash · {cashReceiptKind(r.kind)} · {when(r.created_at)}
                </p>
              </div>
              <p className="font-semibold shrink-0 tabular-nums">{inr(r.amount)}</p>
            </div>
          </Link>
        ))}
        {!data.receipts.length && (
          <p className="text-slate-500 text-sm">No cash received on this date.</p>
        )}
      </div>

      <h2 className="text-sm font-semibold mt-6 mb-2">UPI on {data.date_label}</h2>
      <div className="space-y-2">
        {(data.upi_receipts || []).map((r) => (
          <Link
            key={r.id}
            href={r.invoice_id ? `/print/${r.invoice_id}` : r.customer_id ? `/customers/${r.customer_id}` : "/cash"}
            className="block rounded-2xl bg-white border border-slate-200 px-4 py-3"
          >
            <div className="flex justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium leading-snug">{r.customer_name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {r.invoice_number} · UPI · {cashReceiptKind(r.kind)} · {when(r.created_at)}
                </p>
              </div>
              <p className="font-semibold shrink-0 tabular-nums">{inr(r.amount)}</p>
            </div>
          </Link>
        ))}
        {!(data.upi_receipts || []).length && (
          <p className="text-slate-500 text-sm">No UPI received on this date.</p>
        )}
      </div>
    </div>
  );
}
