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

type DayRow = { date: string; cash: number; upi: number; count: number };

export async function GET(req: NextRequest) {
  const { error } = await requireAdmin();
  if (error) return error;
  const ymd = req.nextUrl.searchParams.get("date") || "";
  const selected = dayBoundsIst(ymd || undefined);

  const [dayRows, receipts, advanceDays, advances] = await Promise.all([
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
        invoice: { select: { id: true, number: true, customerName: true, customerShop: true, customerId: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
    prisma.$queryRaw<{ day: string; method: string; total: unknown; receipts: unknown }[]>`
      SELECT to_char(timezone('Asia/Kolkata', a."createdAt"), 'YYYY-MM-DD') AS day,
             COALESCE(a.method, 'cash') AS method,
             COALESCE(SUM(a.amount), 0) AS total,
             COUNT(*)::int AS receipts
      FROM "Advance" a
      WHERE a."reversedAt" IS NULL
        AND a.kind = 'receive'
      GROUP BY 1, 2
      ORDER BY 1 DESC
      LIMIT 120
    `,
    prisma.advance.findMany({
      where: {
        reversedAt: null,
        kind: "receive",
        createdAt: { gte: selected.start, lt: selected.end },
      },
      include: {
        customer: { select: { id: true, name: true, shop: true } },
      },
      orderBy: { createdAt: "desc" },
    }),
  ]);

  const byDay = new Map<string, DayRow>();
  function addDay(day: string, method: string, totalRaw: unknown, countRaw: unknown) {
    const cur = byDay.get(day) || { date: day, cash: 0, upi: 0, count: 0 };
    const total = money(n(totalRaw));
    if (methodOf(method) === "upi") cur.upi = money(cur.upi + total);
    else cur.cash = money(cur.cash + total);
    cur.count += n(countRaw);
    byDay.set(day, cur);
  }
  for (const row of dayRows) addDay(row.day, row.method, row.total, row.receipts);
  for (const row of advanceDays) addDay(row.day, row.method, row.total, row.receipts);

  type Out = {
    id: string;
    amount: number;
    kind: string;
    method: string;
    note: string;
    created_at: string;
    invoice_id: number | null;
    invoice_number: string;
    customer_name: string;
    customer_shop: string;
    customer_id: number | null;
  };

  const paymentOut: Out[] = receipts.map((p) => ({
    id: `p-${p.id}`,
    amount: money(p.amount),
    kind: p.kind,
    method: methodOf(p.method),
    note: p.note,
    created_at: p.createdAt.toISOString(),
    invoice_id: p.invoiceId,
    invoice_number: p.invoice.number,
    customer_name: p.invoice.customerName,
    customer_shop: p.invoice.customerShop,
    customer_id: p.invoice.customerId,
  }));
  const advanceOut: Out[] = advances.map((a) => ({
    id: `a-${a.id}`,
    amount: money(a.amount),
    kind: "advance",
    method: methodOf(a.method),
    note: a.note,
    created_at: a.createdAt.toISOString(),
    invoice_id: a.invoiceId,
    invoice_number: "Advance",
    customer_name: a.customer.name,
    customer_shop: a.customer.shop,
    customer_id: a.customer.id,
  }));
  const all = [...paymentOut, ...advanceOut].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const cashReceipts = all.filter((p) => p.method === "cash");
  const upiReceipts = all.filter((p) => p.method === "upi");

  return NextResponse.json({
    date: selected.key,
    date_label: dayLabelIst(selected.key),
    total: money(cashReceipts.reduce((s, p) => s + p.amount, 0)),
    count: cashReceipts.length,
    upi_total: money(upiReceipts.reduce((s, p) => s + p.amount, 0)),
    upi_count: upiReceipts.length,
    receipts: cashReceipts,
    upi_receipts: upiReceipts,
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
