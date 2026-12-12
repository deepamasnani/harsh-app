import { NextResponse } from "next/server";
import { requireAdmin, jsonError } from "@/lib/auth";
import { recordAdvance } from "@/lib/advance";
import { money } from "@/lib/money";
import { payMethod } from "@/lib/pay-method";

export const maxDuration = 30;

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { user, error } = await requireAdmin();
  if (error) return error;
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  const amount = money(body.amount);
  try {
    const result = await recordAdvance(
      Number(id),
      amount,
      payMethod(body.method),
      String(body.note || "").trim(),
      user?.username || ""
    );
    return NextResponse.json(result);
  } catch (e: any) {
    const status = Number(e?.status) || 400;
    return jsonError(e instanceof Error ? e.message : "Could not save advance", status);
  }
}
