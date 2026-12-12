export type PayMethod = "cash" | "upi";

export function payMethod(raw: unknown): PayMethod {
  return String(raw || "cash").toLowerCase() === "upi" ? "upi" : "cash";
}

export function payMethodLabel(method?: string | null) {
  return method === "upi" ? "UPI" : "Cash";
}

export function deliveryNote(method: PayMethod, full: boolean) {
  if (full) return method === "upi" ? "Collected in full via UPI" : "Collected in full";
  return method === "upi" ? "Part payment on delivery (UPI)" : "Part payment on delivery";
}

export function paymentLineLabel(kind: string, method?: string | null) {
  if (kind === "advance") return "Advance";
  if (kind === "return") return "Return";
  const via = method === "upi" ? "UPI" : "Cash";
  if (kind === "delivery") return `On delivery · ${via}`;
  return `Collected · ${via}`;
}

export function cashReceiptKind(kind: string) {
  if (kind === "delivery") return "On delivery";
  if (kind === "advance") return "Advance";
  return "Collected";
}
