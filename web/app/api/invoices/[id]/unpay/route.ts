import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/auth";
import { invoiceOut } from "@/lib/invoices";
import { reverseLastCash } from "@/lib/bills";
import { archiveInvoice } from "@/lib/archive";

export const maxDuration = 30;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  try {
    const { invoice } = await reverseLastCash(Number(id), { username: user?.username }, body.payment_id ? Number(body.payment_id) : undefined);
    archiveInvoice(invoice.id).catch(() => undefined);
    return NextResponse.json(invoiceOut(invoice));
  } catch (e) {
    const status = Number((e as { status?: number })?.status) || 400;
    return jsonError(e instanceof Error ? e.message : "Could not undo cash", status);
  }
}
