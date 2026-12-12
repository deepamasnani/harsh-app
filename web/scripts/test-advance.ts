import { prisma } from "../lib/db";
import { advanceBalance, applyAdvance, recordAdvance } from "../lib/advance";
import { deleteInvoiceHard, reverseLastCash } from "../lib/bills";
import { invoiceInclude } from "../lib/invoices";
import { money, todayBoundsUtc } from "../lib/money";

const SKU = "ZZZ-TEST-ADVANCE";
const NAME = "ZZZ Test Advance";
const actor = { username: "test-advance" };

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function cashToday() {
  const { start } = todayBoundsUtc();
  const pay = await prisma.payment.aggregate({
    where: {
      reversedAt: null,
      kind: { in: ["delivery", "settlement"] },
      createdAt: { gte: start },
    },
    _sum: { amount: true },
  });
  const adv = await prisma.advance.aggregate({
    where: {
      reversedAt: null,
      kind: "receive",
      createdAt: { gte: start },
    },
    _sum: { amount: true },
  });
  return money((pay._sum.amount || 0) + (adv._sum.amount || 0));
}

async function cleanup() {
  const product = await prisma.product.findUnique({ where: { sku: SKU } });
  if (product) {
    const bills = await prisma.invoice.findMany({
      where: { items: { some: { productId: product.id } } },
      select: { id: true },
    });
    for (const b of bills) {
      await prisma.invoice.delete({ where: { id: b.id } }).catch(() => undefined);
    }
    await prisma.product.delete({ where: { id: product.id } }).catch(() => undefined);
  }
  const customer = await prisma.customer.findFirst({ where: { name: NAME } });
  if (customer) {
    await prisma.invoice.deleteMany({ where: { customerId: customer.id } });
    await prisma.advance.deleteMany({ where: { customerId: customer.id } }).catch(() => undefined);
    await prisma.customer.delete({ where: { id: customer.id } }).catch(() => undefined);
  }
}

async function main() {
  await cleanup();
  const product = await prisma.product.create({
    data: { sku: SKU, name: NAME, unit: "pcs", price: 100, stock: 50, category: "Test" },
  });
  const customer = await prisma.customer.create({
    data: { name: NAME, nameKey: `zzz-test-advance-${Date.now()}`, phone: "", shop: "" },
  });
  const beforeCash = await cashToday();

  const creditBill = await prisma.invoice.create({
    data: {
      number: `ADV-C-${Date.now()}`,
      customerId: customer.id,
      customerName: customer.name,
      status: "credit",
      subtotal: 200,
      total: 200,
      amountPaid: 0,
      deliveredAt: new Date(),
      items: {
        create: {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          quantity: 2,
          unitPrice: 100,
          lineTotal: 200,
        },
      },
    },
  });

  const received = await recordAdvance(customer.id, 500, "cash", "party advance", actor.username);
  assert(received.applied_to_credit === 200, `expected 200 to credit, got ${received.applied_to_credit}`);
  assert(received.advance === 300, `expected leftover 300, got ${received.advance}`);
  assert(received.balance === 300, `expected wallet 300, got ${received.balance}`);
  const afterReceive = await cashToday();
  assert(money(afterReceive - beforeCash) === 500, `cash should rise by 500, got ${afterReceive - beforeCash}`);
  const settled = await prisma.invoice.findUnique({ where: { id: creditBill.id } });
  assert(settled?.status === "settled", `expected credit settled, got ${settled?.status}`);

  const bill = await prisma.invoice.create({
    data: {
      number: `ADV-B-${Date.now()}`,
      customerId: customer.id,
      customerName: customer.name,
      status: "pending",
      subtotal: 250,
      total: 250,
      amountPaid: 0,
      items: {
        create: {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          quantity: 2.5,
          unitPrice: 100,
          lineTotal: 250,
        },
      },
    },
  });
  await prisma.product.update({ where: { id: product.id }, data: { stock: { decrement: 2.5 } } });

  const delivered = await prisma.$transaction(async (tx) => {
    const adv = await applyAdvance(tx, customer.id, bill.id, 250);
    assert(adv === 250, `expected apply 250, got ${adv}`);
    return tx.invoice.update({
      where: { id: bill.id },
      data: {
        status: "paid",
        amountPaid: 250,
        deliveredAt: new Date(),
        payments: { create: { amount: 250, kind: "advance", method: "advance", note: "Party advance" } },
      },
      include: invoiceInclude,
    });
  });
  assert(delivered.status === "paid", "expected paid after using advance");
  assert((await advanceBalance(prisma, customer.id)) === 50, "wallet leftover should be 50");
  const afterApply = await cashToday();
  assert(money(afterApply - beforeCash) === 500, `applying advance must not add cash, got ${afterApply - beforeCash}`);

  const undone = await reverseLastCash(bill.id, actor);
  assert(undone.invoice.status === "credit", `expected credit after undo, got ${undone.invoice.status}`);
  assert(undone.invoice.amountPaid === 0, `expected 0 paid after undo, got ${undone.invoice.amountPaid}`);
  assert((await advanceBalance(prisma, customer.id)) === 300, "wallet should return to 300");

  await prisma.invoice.update({
    where: { id: bill.id },
    data: {
      status: "paid",
      amountPaid: 250,
      payments: { create: { amount: 250, kind: "advance", method: "advance", note: "Party advance" } },
    },
  });
  await prisma.$transaction(async (tx) => {
    await applyAdvance(tx, customer.id, bill.id, 250);
  });
  const gone = await deleteInvoiceHard(bill.id, actor);
  assert(gone.ok, "delete should succeed");
  assert((await advanceBalance(prisma, customer.id)) === 300, "delete should restore advance");
  const afterDelete = await cashToday();
  assert(money(afterDelete - beforeCash) === 500, "advance receive should still count as cash");

  await cleanup();
  console.log("advance tests passed");
}

main()
  .catch(async (err) => {
    console.error(err);
    await cleanup().catch(() => undefined);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
