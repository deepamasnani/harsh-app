import { prisma } from "../lib/db";
import { applyInvoiceEdit, deleteInvoiceHard, reverseLastCash } from "../lib/bills";
import { invoiceInclude } from "../lib/invoices";
import { money, todayBoundsUtc } from "../lib/money";

const SKU = "ZZZ-TEST-BILL-OPS";
const NAME = "ZZZ Test Bill Ops";
const actor = { username: "test-bill-ops" };

function assert(cond: unknown, msg: string) {
  if (!cond) throw new Error(msg);
}

async function cashToday() {
  const { start } = todayBoundsUtc();
  const rows = await prisma.payment.aggregate({
    where: {
      reversedAt: null,
      kind: { in: ["delivery", "settlement"] },
      createdAt: { gte: start },
    },
    _sum: { amount: true },
  });
  return money(rows._sum.amount || 0);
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
    data: { name: NAME, nameKey: `zzz-test-bill-ops-${Date.now()}`, phone: "", shop: "" },
  });
  const beforeCash = await cashToday();

  const created = await prisma.invoice.create({
    data: {
      number: `TST-${Date.now()}`,
      customerId: customer.id,
      customerName: customer.name,
      status: "pending",
      subtotal: 1000,
      total: 1000,
      amountPaid: 0,
      items: {
        create: {
          productId: product.id,
          sku: product.sku,
          name: product.name,
          unit: product.unit,
          quantity: 10,
          unitPrice: 100,
          lineTotal: 1000,
        },
      },
    },
  });
  await prisma.product.update({ where: { id: product.id }, data: { stock: { decrement: 10 } } });

  const paid = await prisma.invoice.update({
    where: { id: created.id },
    data: {
      status: "paid",
      amountPaid: 1000,
      deliveredAt: new Date(),
      payments: { create: { amount: 1000, kind: "delivery", note: "Collected in full" } },
    },
    include: invoiceInclude,
  });
  assert(paid.status === "paid", "expected paid after delivery");
  const afterPay = await cashToday();
  assert(money(afterPay - beforeCash) === 1000, `cash should rise by 1000, got ${afterPay - beforeCash}`);

  const undone = await reverseLastCash(paid.id, actor);
  assert(undone.invoice.status === "credit", `expected credit after undo, got ${undone.invoice.status}`);
  assert(undone.invoice.amountPaid === 0, `expected 0 paid after undo, got ${undone.invoice.amountPaid}`);
  const afterUndo = await cashToday();
  assert(money(afterUndo - beforeCash) === 0, `cash should ignore reversed receipt, got ${afterUndo - beforeCash}`);

  const edited = await applyInvoiceEdit(
    paid.id,
    [{ product_id: product.id, quantity: 15, unit_price: 100 }],
    undefined,
    actor
  );
  assert(edited.total === 1500, `expected total 1500, got ${edited.total}`);
  assert(edited.status === "credit", `expected credit after adding items, got ${edited.status}`);
  const stockAfterEdit = await prisma.product.findUnique({ where: { id: product.id } });
  assert(stockAfterEdit?.stock === 35, `expected stock 35, got ${stockAfterEdit?.stock}`);

  const gone = await deleteInvoiceHard(edited.id, actor);
  assert(gone.ok, "delete should succeed");
  const missing = await prisma.invoice.findUnique({ where: { id: edited.id } });
  assert(!missing, "deleted bill should not remain");
  const stockAfterDelete = await prisma.product.findUnique({ where: { id: product.id } });
  assert(stockAfterDelete?.stock === 50, `expected stock restored to 50, got ${stockAfterDelete?.stock}`);
  const afterDelete = await cashToday();
  assert(money(afterDelete - beforeCash) === 0, "deleted bill cash should not remain");

  await cleanup();
  console.log("bill-ops tests passed");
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
