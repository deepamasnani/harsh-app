import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { requireAdmin } from "@/lib/auth";
import { dayBoundsIst, dayLabelIst, money } from "@/lib/money";

export const preferredRegion = ["sin1"];

function n(value: unknown) {
  return Number(value || 0);
}

function methodOf(value: string | null | undefined) {
  return value === "upi" ? "upi" : "cash";
}

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const ymd = req.nextUrl.searchParams.get("date") || "";
  const selected = dayBoundsIst(ymd || undefined);

  const [dayRows, receipts] = await Promise.all([
    prisma.$queryRaw<{ day: string; method: string; total: unknown; receipts: unknown }[]>`
      SELECT to_char(timezone('Asia/Kolkata', p."createdAt"), 'YYYY-MM-DD') AS day,
             COALESCE(p.method, 'cash') AS method,
             COALESCE(SUM(p.amount), 0) AS total,
             COUNT(*)::int AS receipts
      FROM "Payment" p
      WHERE p."reversedAt" IS NULL
        AND p.kind IN ('delivery', 'settlement')
      GROUP BY 1, 2
      ORDER BY 1 DESC
      LIMIT 120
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

  const byDay = new Map<string, { date: string; cash: number; upi: number; count: number }>();
  for (const row of dayRows) {
    const cur = byDay.get(row.day) || { date: row.day, cash: 0, upi: 0, count: 0 };
    const total = money(n(row.total));
    if (methodOf(row.method) === "upi") cur.upi = money(cur.upi + total);
    else cur.cash = money(cur.cash + total);
    cur.count += n(row.receipts);
    byDay.set(row.day, cur);
  }

  const cashReceipts = receipts.filter((p) => methodOf(p.method) === "cash");
  const upiReceipts = receipts.filter((p) => methodOf(p.method) === "upi");

  function out(p: (typeof receipts)[number]) {
    return {
      id: p.id,
      amount: money(p.amount),
      kind: p.kind,
      method: methodOf(p.method),
      note: p.note,
      created_at: p.createdAt.toISOString(),
      invoice_id: p.invoiceId,
      invoice_number: p.invoice.number,
      customer_name: p.invoice.customerName,
      customer_shop: p.invoice.customerShop,
    };
  }

  return NextResponse.json({
    date: selected.key,
    date_label: dayLabelIst(selected.key),
    total: money(cashReceipts.reduce((s, p) => s + p.amount, 0)),
    count: cashReceipts.length,
    upi_total: money(upiReceipts.reduce((s, p) => s + p.amount, 0)),
    upi_count: upiReceipts.length,
    receipts: cashReceipts.map(out),
    upi_receipts: upiReceipts.map(out),
    days: [...byDay.values()]
      .sort((a, b) => (a.date < b.date ? 1 : -1))
      .slice(0, 60)
      .map((d) => ({
        date: d.date,
        label: dayLabelIst(d.date),
        total: d.cash,
        upi: d.upi,
        count: d.count,
      })),
  });
}
