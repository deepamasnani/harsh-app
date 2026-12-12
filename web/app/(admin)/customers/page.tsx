"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { inr } from "@/lib/utils";

type Customer = {
  id: number;
  name: string;
  phone: string;
  shop: string;
  invoice_count: number;
  credit_outstanding: number;
  advance_balance?: number;
};

const empty = { name: "", phone: "", shop: "" };

export default function CustomersPage() {
  const nav = useRouter();
  const [rows, setRows] = useState<Customer[]>([]);
  const [q, setQ] = useState("");
  const [err, setErr] = useState("");
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [busy, setBusy] = useState(false);

  async function load() {
    setRows(await api("/api/customers", { skipCache: true }));
  }

  useEffect(() => {
    load().catch((e: Error) => setErr(e.message));
  }, []);

  const needle = q.trim().toLowerCase();
  const shown = useMemo(
    () =>
      needle
        ? rows.filter((c) =>
            [c.name, c.phone, c.shop].some((s) => String(s || "").toLowerCase().includes(needle))
          )
        : rows,
    [rows, needle]
  );

  async function save(e: FormEvent) {
    e.preventDefault();
    setErr("");
    if (!form.name.trim()) {
      setErr("Enter the party name");
      return;
    }
    setBusy(true);
    try {
      const created = await api("/api/customers", {
        method: "POST",
        body: { name: form.name, phone: form.phone, shop: form.shop },
      });
      setForm(empty);
      setOpen(false);
      nav.push(`/customers/${created.id}`);
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-3 mb-1">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Customers</h1>
          <p className="text-slate-500 text-sm mt-1">
            {needle ? `${shown.length} of ${rows.length}` : rows.length} saved names. Add a party here, then bills or
            advance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setOpen((v) => !v);
            setErr("");
          }}
          className="shrink-0 rounded-xl bg-ink text-white px-3 py-2 text-sm font-semibold"
        >
          {open ? "Cancel" : "Add party"}
        </button>
      </div>

      {open && (
        <form onSubmit={save} className="mt-4 mb-4 rounded-3xl bg-white border border-slate-200 p-4 space-y-2">
          <p className="font-semibold">New party</p>
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="Party name"
            className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 outline-none focus:border-ink"
            autoComplete="off"
            autoFocus
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              value={form.phone}
              onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
              placeholder="Phone (optional)"
              inputMode="tel"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 outline-none focus:border-ink"
            />
            <input
              value={form.shop}
              onChange={(e) => setForm((f) => ({ ...f, shop: e.target.value }))}
              placeholder="Shop / site"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 outline-none focus:border-ink"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="w-full rounded-xl bg-brass-600 text-white py-3 text-sm font-semibold disabled:opacity-60"
          >
            {busy ? "Saving…" : "Save party"}
          </button>
        </form>
      )}

      <input
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder="Search name, phone, shop"
        className="w-full rounded-2xl border border-slate-200 bg-white px-3 py-3 mb-4 outline-none focus:border-brass-500"
        autoComplete="off"
      />
      {err && <p className="text-red-700 text-sm mb-3">{err}</p>}
      <div className="space-y-2">
        {shown.map((c) => (
          <Link
            key={c.id}
            href={`/customers/${c.id}`}
            className="block rounded-2xl bg-white border border-slate-200 px-4 py-3"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{c.name}</p>
                <p className="text-xs text-slate-500 mt-0.5">
                  {c.phone || "No phone"}
                  {c.shop && c.shop !== c.name ? ` · ${c.shop}` : ""}
                  {` · ${c.invoice_count} ${c.invoice_count === 1 ? "bill" : "bills"}`}
                </p>
              </div>
              <div className="text-right shrink-0">
                {c.credit_outstanding > 0 && (
                  <p className="text-xs font-semibold text-orange-900">{inr(c.credit_outstanding)}</p>
                )}
                {(c.advance_balance || 0) > 0 && (
                  <p className="text-xs font-semibold text-emerald-800">{inr(c.advance_balance)} adv</p>
                )}
              </div>
            </div>
          </Link>
        ))}
        {!shown.length && (
          <p className="text-slate-500 text-sm">
            {needle ? "No matching customer." : "No saved names yet. Use Add party, or they appear after a bill."}
          </p>
        )}
      </div>
    </div>
  );
}
