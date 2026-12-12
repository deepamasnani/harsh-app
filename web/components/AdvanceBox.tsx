"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { inr } from "@/lib/utils";
import PayMethodToggle from "./PayMethodToggle";
import { PayMethod } from "@/lib/pay-method";

export default function AdvanceBox({
  customerId,
  balance,
  onPaid,
}: {
  customerId: number;
  balance: number;
  onPaid?: () => void;
}) {
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [method, setMethod] = useState<PayMethod>("cash");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  async function save() {
    const n = Number(amount);
    setErr("");
    setOk("");
    if (!n || n <= 0) {
      setErr("Enter the advance amount");
      return;
    }
    setBusy(true);
    try {
      const result = await api(`/api/customers/${customerId}/advance`, {
        method: "POST",
        body: { amount: n, method, note },
      });
      setAmount("");
      setNote("");
      const bits = [];
      if (result.applied_to_credit > 0) bits.push(`${inr(result.applied_to_credit)} settled against credit`);
      if (result.advance > 0) bits.push(`${inr(result.advance)} kept as advance`);
      setOk(bits.join(". ") || "Saved.");
      onPaid?.();
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-4 rounded-3xl bg-white border border-slate-200 p-4">
      <p className="font-semibold">Party advance</p>
      <p className="text-sm text-slate-500 mt-1">
        Money given now. Open credit is cleared first; leftover stays on this party for later bills.
      </p>
      {balance > 0 && (
        <p className="text-emerald-800 font-semibold mt-2">Advance on hand {inr(balance)}</p>
      )}
      <div className="mt-3">
        <PayMethodToggle value={method} onChange={setMethod} />
      </div>
      <div className="flex gap-2 mt-1">
        <input
          inputMode="decimal"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          placeholder="Amount received"
          className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white px-3 py-2.5 outline-none focus:border-ink"
        />
        <button
          type="button"
          disabled={busy}
          onClick={save}
          className="shrink-0 rounded-xl bg-ink text-white px-4 py-2.5 text-sm font-semibold disabled:opacity-60"
        >
          {busy ? "…" : "Save"}
        </button>
      </div>
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Note (optional)"
        className="mt-2 w-full rounded-xl border border-slate-200 bg-white px-3 py-2.5 outline-none focus:border-ink"
      />
      {ok && <p className="text-xs text-emerald-800 mt-2">{ok}</p>}
      {err && <p className="text-xs text-red-700 mt-2">{err}</p>}
    </div>
  );
}
