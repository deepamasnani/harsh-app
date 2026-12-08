import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { dayBoundsIst, dayLabelIst, money } from "@/lib/money";

export const preferredRegion = ["sin1"];

function n(value: unknown) {
  return Number(value || 0);
}

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const ymd = req.nextUrl.searchParams.get("date") || "";
  const selected = dayBoundsIst(ymd || undefined);

  const [days, receipts] = await Promise.all([
    prisma.$queryRaw<{ day: string; total: unknown; receipts: unknown }[]>`
      SELECT to_char(timezone('Asia/Kolkata', p."createdAt"), 'YYYY-MM-DD') AS day,
             COALESCE(SUM(p.amount), 0) AS total,
             COUNT(*)::int AS receipts
      FROM "Payment" p
      WHERE p."reversedAt" IS NULL
        AND p.kind IN ('delivery', 'settlement')
      GROUP BY 1
      ORDER BY 1 DESC
      LIMIT 60
    `,
    prisma.payment.findMany({
      where: {
        reversedAt: null,
        kind: { in: ["delivery", "settlement"] },
        createdAt: { gte: selected.start, lt: selected.end },
      },
      include: {
        invoice: { select: { id: true, number: true, customerName: true, customerShop: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const dayTotal = money(receipts.reduce((s, p) => s + p.amount, 0));
  return NextResponse.json({
    date: selected.key,
    date_label: dayLabelIst(selected.key),
    total: dayTotal,
    count: receipts.length,
    receipts: receipts.map((p) => ({
      id: p.id,
      amount: money(p.amount),
      kind: p.kind,
      note: p.note,
      created_at: p.createdAt.toISOString(),
      invoice_id: p.invoiceId,
      invoice_number: p.invoice.number,
      customer_name: p.invoice.customerName,
      customer_shop: p.invoice.customerShop,
    })),
    days: days.map((d) => ({
      date: d.day,
      label: dayLabelIst(d.day),
      total: money(n(d.total)),
      count: n(d.receipts),
    })),
  });
}
