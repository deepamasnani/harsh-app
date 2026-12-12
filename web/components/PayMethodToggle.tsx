"use client";

import { PayMethod } from "@/lib/pay-method";

export default function PayMethodToggle({
  value,
  onChange,
}: {
  value: PayMethod;
  onChange: (method: PayMethod) => void;
}) {
  return (
    <div className="flex gap-1 mb-2">
      {([
        { id: "cash", label: "Cash" },
        { id: "upi", label: "UPI" },
      ] as const).map((m) => (
        <button
          key={m.id}
          type="button"
          onClick={() => onChange(m.id)}
          className={`flex-1 rounded-xl py-2 text-sm font-semibold ${
            value === m.id ? "bg-ink text-white" : "bg-white border border-slate-200 text-slate-600"
          }`}
        >
          {m.label}
        </button>
      ))}
    </div>
  );
}
