import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin, requireUser, jsonError } from "@/lib/auth";
import { advanceBalance } from "@/lib/advance";
import { invoiceInclude, invoiceOut } from "@/lib/invoices";
import { applyInvoiceEdit, deleteInvoiceHard } from "@/lib/bills";
import { staffCanSeeInvoice } from "@/lib/money";
import { archiveInvoice } from "@/lib/archive";

export const maxDuration = 60;

function billError(e: unknown) {
  const status = Number((e as { status?: number })?.status) || 400;
  const msg = e instanceof Error ? e.message : "Request failed";
  return jsonError(msg, status);
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (error) return error;
  const { id } = await params;
  const inv = await prisma.invoice.findUnique({ where: { id: Number(id) }, include: invoiceInclude });
  if (!inv) return jsonError("Invoice not found", 404);
  if (user!.role === "staff" && !staffCanSeeInvoice(inv)) {
    return jsonError("Invoice not found", 404);
  }
  const data = invoiceOut(inv) as Record<string, unknown>;
  data.advance_balance = inv.customerId ? await advanceBalance(prisma, inv.customerId) : 0;
  return NextResponse.json(data);
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const items = Array.isArray(body.items) ? body.items : [];
  try {
    const updated = await applyInvoiceEdit(Number(id), items, body.notes, { username: user?.username });
    archiveInvoice(updated.id).catch(() => undefined);
    return NextResponse.json(invoiceOut(updated));
  } catch (e) {
    return billError(e);
  }
}

export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  try {
    const result = await deleteInvoiceHard(Number(id), { username: user?.username });
    return NextResponse.json(result);
  } catch (e) {
    return billError(e);
  }
}
