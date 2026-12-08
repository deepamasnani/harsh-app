import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin, requireUser, jsonError } from "@/lib/auth";
import { getOrCreateCustomer } from "@/lib/customers";
import { invoiceInclude, invoiceOut, nextNumber } from "@/lib/invoices";
import { money, todayBoundsUtc } from "@/lib/money";
import { archiveInvoice } from "@/lib/archive";

export const maxDuration = 60;
export const preferredRegion = ["sin1"];

export async function GET(req: NextRequest) {
  const { user, error } = await requireUser();
  if (error) return error;
  const status = req.nextUrl.searchParams.get("status") || "";
  const q = req.nextUrl.searchParams.get("q")?.trim() || "";
  const where: Record<string, unknown> = {};
  if (status) where.status = status;
  else where.status = { not: "cancelled" };
  if (q) {
    where.OR = [
      { number: { contains: q, mode: "insensitive" } },
      { customerName: { contains: q, mode: "insensitive" } },
      { customerPhone: { contains: q, mode: "insensitive" } },
      { customerShop: { contains: q, mode: "insensitive" } },
    ];
  }
  if (user!.role === "staff") {
    const { start, end } = todayBoundsUtc();
    if (status === "cancelled") return NextResponse.json([]);
    where.AND = [
      { status: status ? status : { not: "cancelled" } },
      {
        OR: [
          { status: "pending" },
          { createdAt: { gte: start, lt: end } },
          { deliveredAt: { gte: start, lt: end } },
        ],
      },
    ];
  }
  const rows = await prisma.invoice.findMany({
    where,
    include: {
      items: { select: { id: true } },
      payments: { orderBy: { createdAt: "asc" } },
    },
    orderBy: { createdAt: "desc" },
    take: user!.role === "staff" || status === "credit" ? 200 : 80,
  });
  return NextResponse.json(rows.map((inv) => invoiceOut(inv as any, false)));
}

export async function POST(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const body = await req.json();
  const customerName = String(body.customer_name || "").trim();
  if (!customerName) return jsonError("Customer name is required");
  const items = Array.isArray(body.items) ? body.items : [];
  if (!items.length) return jsonError("Add at least one item");

  const lines: {
    productId: number;
    sku: string;
    name: string;
    unit: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
  }[] = [];
  let subtotal = 0;
  const stockMoves: { id: number; qty: number; price: number }[] = [];
  const catalog = await prisma.product.findMany({
    where: { id: { in: items.map((row: { product_id: number }) => Number(row.product_id)) } },
  });
  const byId = new Map(catalog.map((p) => [p.id, p]));
  for (const row of items) {
    const quantity = Number(row.quantity);
    if (quantity <= 0) return jsonError("Quantity must be more than 0");
    const product = byId.get(Number(row.product_id));
    if (!product || !product.isActive) return jsonError(`Unknown product id ${row.product_id}`);
    const rawPrice = row.unit_price ?? row.price;
    const unitPrice = rawPrice === undefined || rawPrice === null || rawPrice === "" ? product.price : Number(rawPrice);
    if (!Number.isFinite(unitPrice) || unitPrice < 0) return jsonError(`Enter a valid rate for ${product.name}`);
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
    stockMoves.push({ id: product.id, qty: quantity, price: money(unitPrice) });
  }

  const cust = await getOrCreateCustomer(customerName, body.customer_phone, body.customer_shop);
  const number = await nextNumber(prisma);
  const inv = await prisma.$transaction(async (tx) => {
    for (const m of stockMoves) {
      await tx.product.update({
        where: { id: m.id },
        data: {
          stock: { decrement: m.qty },
          ...(m.price > 0 ? { price: m.price } : {}),
        },
      });
    }
    return tx.invoice.create({
      data: {
        number,
        customerId: cust.id,
        customerName: cust.name,
        customerPhone: cust.phone,
        customerShop: cust.shop,
        notes: String(body.notes || "").trim(),
        status: "pending",
        subtotal: money(subtotal),
        total: money(subtotal),
        amountPaid: 0,
        items: { create: lines },
      },
      include: invoiceInclude,
    });
  });
  archiveInvoice(inv.id).catch(() => undefined);
  return NextResponse.json(invoiceOut(inv));
}
