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
  const via = method === "upi" ? "UPI" : "Cash";
  if (kind === "delivery") return `On delivery · ${via}`;
  if (kind === "return") return "Return";
  return `Collected · ${via}`;
}
