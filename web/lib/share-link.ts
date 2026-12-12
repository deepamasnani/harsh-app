import { createHmac, timingSafeEqual } from "crypto";

function secret() {
  return process.env.JWT_SECRET || "harsh-hardware-change-me-in-production";
}

export function invoiceShareToken(invoiceId: number) {
  const body = String(invoiceId);
  const sig = createHmac("sha256", secret()).update(body).digest("base64url").slice(0, 22);
  return `${invoiceId}.${sig}`;
}

export function parseInvoiceShareToken(token: string) {
  const raw = String(token || "").trim();
  const dot = raw.indexOf(".");
  if (dot < 1) return null;
  const id = Number(raw.slice(0, dot));
  const sig = raw.slice(dot + 1);
  if (!Number.isInteger(id) || id <= 0 || !sig) return null;
  const expect = createHmac("sha256", secret()).update(String(id)).digest("base64url").slice(0, 22);
  const a = Buffer.from(sig);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  return id;
}
