"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { inr } from "@/lib/utils";

export default function BillActions({
  invoice,
  onDone,
  onDeleted,
  showView = true,
  allowCancel = true,
}: {
  invoice: any;
  onDone?: () => void;
  onDeleted?: () => void;
  showView?: boolean;
  allowCancel?: boolean;
}) {
  const nav = useRouter();
  const [busy, setBusy] = useState("");
  const [err, setErr] = useState("");

  const cashPayments = (invoice.payments || []).filter(
    (p: any) => p.kind === "delivery" || p.kind === "settlement" || p.kind === "advance"
  );
  const lastCash = cashPayments[cashPayments.length - 1];
  const canEdit = invoice.status && invoice.status !== "cancelled";
  const canDelete = canEdit;
  const canUndo = Boolean(lastCash);
  const canCancel = allowCancel && invoice.status === "pending";

  async function undoCash() {
    if (!lastCash) return;
    if (
      !confirm(
        lastCash.kind === "advance"
          ? `Undo advance of ${inr(lastCash.amount)} on ${invoice.number}? That money goes back on this party's advance.`
          : `Undo ${lastCash.method === "upi" ? "UPI" : "cash"} received of ${inr(lastCash.amount)} on ${invoice.number}? The bill will go back to unpaid/credit if anything is still due.`
      )
    ) {
      return;
    }
    setErr("");
    setBusy("unpay");
    try {
      await api(`/api/invoices/${invoice.id}/unpay`, { method: "POST", body: { payment_id: lastCash.id } });
      onDone?.();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  async function remove() {
    if (
      !confirm(
        `Delete bill ${invoice.number}? Stock, cash received, and this party's ledger will be reversed. This cannot be undone.`
      )
    ) {
      return;
    }
    setErr("");
    setBusy("delete");
    try {
      await api(`/api/invoices/${invoice.id}`, { method: "DELETE" });
      if (onDeleted) onDeleted();
      else if (onDone) onDone();
      else nav.push("/invoices");
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  async function cancel() {
    if (!confirm("Cancel this pending bill and restore stock?")) return;
    setErr("");
    setBusy("cancel");
    try {
      await api(`/api/invoices/${invoice.id}/cancel`, { method: "POST" });
      onDone?.();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy("");
    }
  }

  if (!canEdit && !showView) return null;

  return (
    <div className="mt-3">
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-sm">
        {showView && (
          <Link href={`/print/${invoice.id}`} className="underline">
            View / print
          </Link>
        )}
        {canEdit && (
          <Link href={`/billing?edit=${invoice.id}`} className="underline">
            Edit bill
          </Link>
        )}
        {canUndo && (
          <button type="button" disabled={Boolean(busy)} onClick={undoCash} className="text-stone-600 disabled:opacity-50">
            {busy === "unpay"
              ? "Undoing…"
              : lastCash?.kind === "advance"
                ? "Undo advance"
                : lastCash?.method === "upi"
                  ? "Undo UPI"
                  : "Undo cash"}
          </button>
        )}
        {canCancel && (
          <button type="button" disabled={Boolean(busy)} onClick={cancel} className="text-stone-500 disabled:opacity-50">
            {busy === "cancel" ? "Cancelling…" : "Cancel bill"}
          </button>
        )}
        {canDelete && (
          <button type="button" disabled={Boolean(busy)} onClick={remove} className="text-red-700 disabled:opacity-50">
            {busy === "delete" ? "Deleting…" : "Delete bill"}
          </button>
        )}
      </div>
      {err && <p className="text-xs text-red-700 mt-1">{err}</p>}
    </div>
  );
}
