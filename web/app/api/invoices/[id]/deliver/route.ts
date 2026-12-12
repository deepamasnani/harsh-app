import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireUser, jsonError } from "@/lib/auth";
import { applyAdvance } from "@/lib/advance";
import { invoiceInclude, invoiceOut } from "@/lib/invoices";
import { money } from "@/lib/money";
import { deliveryNote, payMethod } from "@/lib/pay-method";
import { archiveInvoice, pngFromDataUrl } from "@/lib/archive";
import { digitsOnly } from "@/lib/phone";

export const maxDuration = 60;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireUser();
  if (error) return error;
  const { id } = await params;
  const inv = await prisma.invoice.findUnique({ where: { id: Number(id) }, include: invoiceInclude });
  if (!inv) return jsonError("Invoice not found", 404);
  if (inv.status !== "pending") return jsonError("This receipt is already closed");
  const body = await req.json();
  if (!["paid", "credit"].includes(body.payment)) return jsonError("payment must be paid or credit");
  const method = payMethod(body.method);
  const extra = money(body.amount_paid);
  if (extra < 0) return jsonError("Part payment cannot be negative");
  if (extra > inv.total) return jsonError("Part payment cannot exceed the bill");

  const useAdvance = body.use_advance !== false && Boolean(inv.customerId);
  const wantAdvance = useAdvance ? inv.total : 0;

  let signaturePng: Buffer | null = null;
  const willNeedSigCheck = body.payment === "credit";

  let updated;
  try {
    updated = await prisma.$transaction(async (tx) => {
    const adv = inv.customerId ? await applyAdvance(tx, inv.customerId, inv.id, wantAdvance) : 0;
    const remaining = money(Math.max(0, inv.total - adv));
    const collected = body.payment === "paid" ? remaining : money(Math.min(extra, remaining));
    if (collected < 0) throw Object.assign(new Error("Part payment cannot be negative"), { status: 400 });
    const paid = money(adv + collected);
    const fullyPaid = paid >= inv.total;
    if (!fullyPaid && willNeedSigCheck && !body.signature) {
      throw Object.assign(new Error("Customer signature is required for the remaining credit"), { status: 400 });
    }
    if (!fullyPaid && !willNeedSigCheck) {
      throw Object.assign(new Error("Collect the remaining amount or save as credit"), { status: 400 });
    }

    const payments: { amount: number; kind: string; method: string; note: string }[] = [];
    if (adv > 0) {
      payments.push({ amount: adv, kind: "advance", method: "advance", note: "Party advance" });
    }
    if (collected > 0) {
      payments.push({
        amount: collected,
        kind: "delivery",
        method,
        note: deliveryNote(method, fullyPaid && adv <= 0),
      });
    }

    if (!fullyPaid) {
      try {
        signaturePng = pngFromDataUrl(String(body.signature));
      } catch {
        throw Object.assign(new Error("Invalid signature image"), { status: 400 });
      }
      if (!signaturePng || signaturePng.length < 80) {
        throw Object.assign(new Error("Signature is empty"), { status: 400 });
      }
    }

    const phone = digitsOnly(body.phone);
    if (phone && inv.customerId) {
      await tx.customer.update({
        where: { id: inv.customerId },
        data: { phone },
      });
    }

    return tx.invoice.update({
      where: { id: inv.id },
      data: {
        status: fullyPaid ? "paid" : "credit",
        amountPaid: fullyPaid ? money(inv.total) : paid,
        deliveredAt: new Date(),
        signaturePath: fullyPaid ? inv.signaturePath : `${inv.number}.png`,
        customerPhone: phone || inv.customerPhone,
        payments: payments.length ? { create: payments } : undefined,
      },
      include: invoiceInclude,
    });
    });
  } catch (e: any) {
    const status = Number(e?.status) || 400;
    return jsonError(e instanceof Error ? e.message : "Could not save delivery", status);
  }

  await archiveInvoice(updated.id, signaturePng);
  const fresh = await prisma.invoice.findUnique({ where: { id: updated.id }, include: invoiceInclude });
  const out = invoiceOut(fresh || updated) as Record<string, unknown>;
  return NextResponse.json(out);
}
