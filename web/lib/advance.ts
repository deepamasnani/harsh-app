import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import { applyAmountToCredit } from "./credit";
import { money } from "./money";
import { PayMethod } from "./pay-method";

export async function advanceBalance(
  tx: Prisma.TransactionClient | typeof prisma,
  customerId: number
) {
  const rows = await tx.advance.aggregate({
    where: { customerId, reversedAt: null },
    _sum: { amount: true },
  });
  return money(Math.max(0, rows._sum.amount || 0));
}

export async function applyAdvance(
  tx: Prisma.TransactionClient,
  customerId: number,
  invoiceId: number,
  want: number
) {
  const take = money(Math.min(await advanceBalance(tx, customerId), want));
  if (take <= 0) return 0;
  await tx.advance.create({
    data: {
      customerId,
      amount: money(-take),
      method: "apply",
      kind: "apply",
      note: "Applied to bill",
      invoiceId,
    },
  });
  return take;
}

export async function restoreAdvance(
  tx: Prisma.TransactionClient,
  customerId: number,
  amount: number,
  invoiceId?: number | null
) {
  const n = money(amount);
  if (n <= 0) return;
  await tx.advance.create({
    data: {
      customerId,
      amount: n,
      method: "apply",
      kind: "reverse",
      note: "Unapplied from bill",
      invoiceId: invoiceId || undefined,
    },
  });
}

export async function recordAdvance(
  customerId: number,
  amount: number,
  method: PayMethod,
  note: string,
  actorUsername = ""
) {
  const value = money(amount);
  if (value <= 0) throw new Error("Enter an amount greater than 0");
  const customer = await prisma.customer.findUnique({ where: { id: customerId } });
  if (!customer) throw Object.assign(new Error("Customer not found"), { status: 404 });

  return prisma.$transaction(async (tx) => {
    const applied = await applyAmountToCredit(
      tx,
      customerId,
      value,
      "settlement",
      note || "Advance applied to credit",
      method
    );
    const leftover = money(value - applied);
    if (leftover > 0) {
      await tx.advance.create({
        data: {
          customerId,
          amount: leftover,
          method,
          kind: "receive",
          note: note || "Party advance",
        },
      });
    }
    await tx.auditLog.create({
      data: {
        action: "advance_received",
        customerName: customer.name,
        amount: value,
        detail: JSON.stringify({ method, applied, leftover, customer_id: customerId }),
        actorUsername,
      },
    });
    return {
      collected: value,
      applied_to_credit: applied,
      advance: leftover,
      balance: await advanceBalance(tx, customerId),
    };
  });
}
