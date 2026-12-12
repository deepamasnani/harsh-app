import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError, requireAdmin } from "@/lib/auth";
import { getOrCreateCustomer } from "@/lib/customers";
import { customerKey, money } from "@/lib/money";

export const preferredRegion = ["sin1"];

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const q = req.nextUrl.searchParams.get("q")?.trim() || "";
  const limitRaw = Number(req.nextUrl.searchParams.get("limit"));
  const take = limitRaw
    ? Math.min(Math.max(limitRaw, 1), 2000)
    : undefined;
  const [rows, advanceRows] = await Promise.all([
    prisma.customer.findMany({
      where: q
        ? {
            OR: [
              { name: { contains: q, mode: "insensitive" } },
              { phone: { contains: q, mode: "insensitive" } },
              { shop: { contains: q, mode: "insensitive" } },
            ],
          }
        : {},
      orderBy: { name: "asc" },
      ...(take ? { take } : {}),
      include: {
        _count: { select: { invoices: true } },
        invoices: {
          where: { status: "credit" },
          select: { total: true, amountPaid: true },
        },
      },
    }),
    prisma.advance.groupBy({
      by: ["customerId"],
      where: { reversedAt: null },
      _sum: { amount: true },
    }),
  ]);
  const advanceMap = new Map(advanceRows.map((r) => [r.customerId, money(r._sum.amount || 0)]));
  return NextResponse.json(
    rows.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone || "",
      shop: c.shop || "",
      invoice_count: c._count.invoices,
      credit_outstanding: c.invoices.reduce((s, inv) => s + Math.max(0, inv.total - inv.amountPaid), 0),
      advance_balance: Math.max(0, money(advanceMap.get(c.id) || 0)),
      customer_key: customerKey(c.name, c.phone, c.id),
    }))
  );
}

export async function POST(req: Request) {
  const { error } = await requireAdmin();
  if (error) return error;
  const body = await req.json().catch(() => ({}));
  const name = String(body.name || "").trim();
  if (!name) return jsonError("Enter the party name");
  try {
    const created = await getOrCreateCustomer(name, String(body.phone || ""), String(body.shop || ""));
    return NextResponse.json({
      id: created.id,
      name: created.name,
      phone: created.phone || "",
      shop: created.shop || "",
      invoice_count: 0,
      credit_outstanding: 0,
      advance_balance: 0,
      customer_key: customerKey(created.name, created.phone, created.id),
    });
  } catch (e) {
    return jsonError(e instanceof Error ? e.message : "Could not save this party");
  }
}
