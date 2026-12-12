import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { restoreAdvance } from "./advance";
import { invoiceInclude } from "./invoices";
import { money } from "./money";

export const CASH_KINDS = ["delivery", "settlement"] as const;

export type BillActor = { username?: string | null };

export type BillLineInput = {
  product_id?: number;
  quantity?: number;
  unit_price?: number | string | null;
  price?: number | string | null;
};

export type ResolvedLine = {
  productId: number;
  sku: string;
  name: string;
  unit: string;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
};

export function isCashKind(kind: string) {
  return kind === "delivery" || kind === "settlement";
}

export function isReversibleKind(kind: string) {
  return kind === "delivery" || kind === "settlement" || kind === "advance";
}

export function activePayments<T extends { reversedAt?: Date | null }>(payments: T[]) {
  return payments.filter((p) => !p.reversedAt);
}

export function paidFromPayments(payments: { amount: number; kind: string; reversedAt?: Date | null }[]) {
  return money(activePayments(payments).reduce((s, p) => s + Number(p.amount || 0), 0));
}

export function statusFromPaid(delivered: boolean, previousStatus: string, total: number, paid: number) {
  if (!delivered) return "pending";
  if (paid >= total) return previousStatus === "settled" ? "settled" : "paid";
  return "credit";
}

export async function writeAudit(
  tx: Prisma.TransactionClient | typeof prisma,
  row: {
    action: string;
    invoiceId?: number | null;
    invoiceNumber?: string;
    customerName?: string;
    amount?: number;
    detail?: string;
    actorUsername?: string;
  }
) {
  await tx.auditLog.create({
    data: {
      action: row.action,
      invoiceId: row.invoiceId ?? null,
      invoiceNumber: row.invoiceNumber || "",
      customerName: row.customerName || "",
      amount: money(row.amount || 0),
      detail: row.detail || "",
      actorUsername: row.actorUsername || "",
    },
  });
}

export async function resolveBillLines(items: BillLineInput[]): Promise<{ lines: ResolvedLine[]; subtotal: number }> {
  if (!items.length) throw new Error("Add at least one item");
  const catalog = await prisma.product.findMany({
    where: { id: { in: items.map((row) => Number(row.product_id)) } },
  });
  const byId = new Map(catalog.map((p) => [p.id, p]));
  const lines: ResolvedLine[] = [];
  let subtotal = 0;
  for (const row of items) {
    const quantity = Number(row.quantity);
    if (!Number.isFinite(quantity) || quantity <= 0) throw new Error("Quantity must be more than 0");
    const product = byId.get(Number(row.product_id));
    if (!product || !product.isActive) throw new Error(`Unknown product id ${row.product_id}`);
    const rawPrice = row.unit_price ?? row.price;
    const unitPrice =
      rawPrice === undefined || rawPrice === null || rawPrice === "" ? product.price : Number(rawPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) throw new Error(`Enter a valid rate for ${product.name}`);
    const lineTotal = money(unitPrice * quantity);
    subtotal += lineTotal;
    lines.push({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      unit: product.unit,
      quantity,
      unitPrice: money(unitPrice),
      lineTotal,
    });
  }
  return { lines, subtotal: money(subtotal) };
}

export async function applyInvoiceEdit(
  invoiceId: number,
  items: BillLineInput[],
  notes: string | undefined,
  actor: BillActor
) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw Object.assign(new Error("Invoice not found"), { status: 404 });
  if (inv.status === "cancelled") throw new Error("Cancelled bills cannot be edited");
  const { lines, subtotal } = await resolveBillLines(items);
  const delivered = Boolean(inv.deliveredAt) && inv.status !== "pending";
  const cashPaid = paidFromPayments(inv.payments);
  const amountPaid = money(Math.min(cashPaid, subtotal));
  const nextStatus = statusFromPaid(delivered, inv.status, subtotal, amountPaid);

  const oldQty = new Map<number, number>();
  for (const item of inv.items) {
    if (!item.productId) continue;
    oldQty.set(item.productId, (oldQty.get(item.productId) || 0) + item.quantity);
  }
  const newQty = new Map<number, number>();
  const priceById = new Map<number, number>();
  for (const line of lines) {
    newQty.set(line.productId, (newQty.get(line.productId) || 0) + line.quantity);
    if (line.unitPrice > 0) priceById.set(line.productId, line.unitPrice);
  }
  const productIds = [...new Set([...oldQty.keys(), ...newQty.keys()])];
  const products = await prisma.product.findMany({ where: { id: { in: productIds } } });
  const productById = new Map(products.map((p) => [p.id, p]));

  for (const id of productIds) {
    const next = newQty.get(id) || 0;
    const prev = oldQty.get(id) || 0;
    const delta = money(next - prev);
    if (delta <= 0) continue;
    const product = productById.get(id);
    if (!product) throw new Error("A SKU on this bill is no longer in stock records");
    if (product.stock + 1e-9 < delta) {
      throw new Error(`Not enough stock for ${product.name} (${product.stock} left)`);
    }
  }

  const updated = await prisma.$transaction(async (tx) => {
    for (const id of productIds) {
      const next = newQty.get(id) || 0;
      const prev = oldQty.get(id) || 0;
      const delta = money(next - prev);
      if (!delta) continue;
      if (delta < 0 && !productById.get(id)) continue;
      const price = priceById.get(id);
      await tx.product.update({
        where: { id },
        data: {
          stock: delta > 0 ? { decrement: delta } : { increment: money(-delta) },
          ...(price && price > 0 ? { price } : {}),
        },
      });
    }
    await tx.invoiceItem.deleteMany({ where: { invoiceId: inv.id } });
    const row = await tx.invoice.update({
      where: { id: inv.id },
      data: {
        notes: notes == null ? inv.notes : String(notes).trim(),
        subtotal,
        total: subtotal,
        amountPaid,
        status: nextStatus,
        settledAt: amountPaid >= subtotal ? inv.settledAt : null,
        items: { create: lines },
      },
      include: invoiceInclude,
    });
    await writeAudit(tx, {
      action: "invoice_edited",
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      customerName: inv.customerName,
      amount: subtotal,
      detail: JSON.stringify({
        from_total: money(inv.total),
        to_total: subtotal,
        from_paid: money(inv.amountPaid),
        to_paid: amountPaid,
        from_status: inv.status,
        to_status: nextStatus,
      }),
      actorUsername: actor.username || "",
    });
    return row;
  });
  return updated;
}

export async function reverseLastCash(invoiceId: number, actor: BillActor, paymentId?: number) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw Object.assign(new Error("Invoice not found"), { status: 404 });
  const cash = activePayments(inv.payments)
    .filter((p) => isReversibleKind(p.kind))
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id);
  if (!cash.length) throw new Error("No cash receipt to undo on this bill");
  const target = paymentId ? cash.find((p) => p.id === paymentId) : cash[0];
  if (!target) throw new Error("That cash receipt was not found");

  const updated = await prisma.$transaction(async (tx) => {
    await tx.payment.update({ where: { id: target.id }, data: { reversedAt: new Date() } });
    if (target.kind === "advance" && inv.customerId) {
      await restoreAdvance(tx, inv.customerId, target.amount, inv.id);
    }
    const remaining = inv.payments.filter((p) => p.id !== target.id && !p.reversedAt);
    const paid = money(Math.min(paidFromPayments(remaining), inv.total));
    const delivered = Boolean(inv.deliveredAt) && inv.status !== "pending";
    const nextStatus = statusFromPaid(delivered, inv.status, inv.total, paid);
    const row = await tx.invoice.update({
      where: { id: inv.id },
      data: {
        amountPaid: paid,
        status: nextStatus,
        settledAt: paid >= inv.total ? inv.settledAt : null,
      },
      include: invoiceInclude,
    });
    await writeAudit(tx, {
      action: "payment_reversed",
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      customerName: inv.customerName,
      amount: target.amount,
      detail: JSON.stringify({
        payment_id: target.id,
        kind: target.kind,
        from_status: inv.status,
        to_status: nextStatus,
        from_paid: money(inv.amountPaid),
        to_paid: paid,
      }),
      actorUsername: actor.username || "",
    });
    return row;
  });
  return { invoice: updated, reversed: target };
}

export async function deleteInvoiceHard(invoiceId: number, actor: BillActor) {
  const inv = await prisma.invoice.findUnique({ where: { id: invoiceId }, include: invoiceInclude });
  if (!inv) throw Object.assign(new Error("Invoice not found"), { status: 404 });
  if (inv.status === "cancelled") throw new Error("This bill is already cancelled");

  await prisma.$transaction(async (tx) => {
    for (const item of inv.items) {
      if (!item.productId) continue;
      await tx.product.update({
        where: { id: item.productId },
        data: { stock: { increment: item.quantity } },
      });
    }
    if (inv.customerId) {
      const adv = money(
        activePayments(inv.payments)
          .filter((p) => p.kind === "advance")
          .reduce((s, p) => s + p.amount, 0)
      );
      if (adv > 0) await restoreAdvance(tx, inv.customerId, adv, inv.id);
    }
    await writeAudit(tx, {
      action: "invoice_deleted",
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      customerName: inv.customerName,
      amount: inv.total,
      detail: JSON.stringify({
        status: inv.status,
        total: money(inv.total),
        amount_paid: money(inv.amountPaid),
        items: inv.items.map((it) => ({
          sku: it.sku,
          name: it.name,
          quantity: it.quantity,
          unit_price: it.unitPrice,
          line_total: it.lineTotal,
        })),
        payments: activePayments(inv.payments).map((p) => ({
          id: p.id,
          amount: p.amount,
          kind: p.kind,
        })),
      }),
      actorUsername: actor.username || "",
    });
    await tx.invoice.delete({ where: { id: inv.id } });
  });
  return { ok: true, number: inv.number };
}
