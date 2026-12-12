export function digitsOnly(raw: unknown) {
  return String(raw || "").replace(/\D/g, "");
}

/** WhatsApp wa.me id: 91 + 10-digit Indian mobile, or a full international number. */
export function toWaNumber(raw: unknown) {
  let n = digitsOnly(raw);
  if (!n) return "";
  if (n.startsWith("00")) n = n.slice(2);
  if (n.length === 11 && n.startsWith("0")) n = n.slice(1);
  if (n.length === 10) n = `91${n}`;
  if (n.length < 11 || n.length > 15) return "";
  return n;
}
