import { inr } from "./utils";
import { toWaNumber } from "./phone";

export function billShareUrl(shareToken: string, origin?: string) {
  const base = (origin || (typeof window !== "undefined" ? window.location.origin : "")).replace(/\/$/, "");
  return `${base}/api/share/invoice/${encodeURIComponent(shareToken)}`;
}

export function billWhatsAppText(inv: {
  number?: string;
  total?: number;
  balance?: number;
  status?: string;
  shop?: { name?: string };
  share_token?: string;
}) {
  const shop = inv.shop?.name || "Meraki Edge Band";
  const lines = [shop, `Bill ${inv.number || ""}`, `Total ${inr(inv.total)}`];
  if (Number(inv.balance) > 0 && inv.status === "credit") {
    lines.push(`Due ${inr(inv.balance)}`);
  }
  if (inv.share_token) lines.push(billShareUrl(inv.share_token));
  return lines.filter(Boolean).join("\n");
}

export function whatsappBillUrl(
  phone: unknown,
  inv: {
    number?: string;
    total?: number;
    balance?: number;
    status?: string;
    shop?: { name?: string };
    share_token?: string;
  }
) {
  const n = toWaNumber(phone);
  if (!n || !inv.share_token) return "";
  return `https://wa.me/${n}?text=${encodeURIComponent(billWhatsAppText(inv))}`;
}

export function openWhatsAppBill(url: string) {
  if (!url) return false;
  const popup = window.open(url, "_blank");
  if (!popup) window.location.assign(url);
  return true;
}
