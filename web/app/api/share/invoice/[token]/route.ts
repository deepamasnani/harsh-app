import { NextResponse } from "next/server";
import { prisma } from "@/lib/db";
import { jsonError } from "@/lib/auth";
import { downloadDriveFile } from "@/lib/drive";
import { archiveInvoice } from "@/lib/archive";
import { invoiceInclude } from "@/lib/invoices";
import { buildInvoicePdf } from "@/lib/pdf";
import { parseInvoiceShareToken } from "@/lib/share-link";

export const maxDuration = 60;

export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const id = parseInvoiceShareToken(token);
  if (!id) return jsonError("This bill link is not valid", 404);
  const inv = await prisma.invoice.findUnique({ where: { id }, include: invoiceInclude });
  if (!inv || inv.status === "cancelled") return jsonError("Invoice not found", 404);
  let sig: Buffer | null = null;
  if (inv.signatureFileId) {
    try {
      sig = await downloadDriveFile(inv.signatureFileId);
    } catch {
      sig = null;
    }
  }
  const pdf = await buildInvoicePdf(inv, sig);
  archiveInvoice(inv.id, sig).catch(() => undefined);
  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${inv.number}.pdf"`,
      "Cache-Control": "private, max-age=300",
    },
  });
}
