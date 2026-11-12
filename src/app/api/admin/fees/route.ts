import { NextResponse } from "next/server";
import { getAdminSession } from "@/backend/auth/session";
import {
  recordManualPayment,
  PAYMENT_DURATION_MONTHS_OPTIONS,
  type PaymentDurationMonths,
} from "@/backend/services/admin/feesAdmin";
import { recordAuditLog } from "@/backend/services/admin/auditLog";

export async function POST(request: Request) {
  const session = await getAdminSession();
  if (!session) return NextResponse.json({ status: "error" }, { status: 401 });

  const body = await request.json().catch(() => null);
  const amount = Number(body?.amount);
  // Truthy alone let through negative/NaN/absurd values (`!amount` is false
  // for -500) — a real fee is a positive, finite number with a sane upper
  // bound (no legitimate gym fee is anywhere near this).
  const MAX_FEE_AMOUNT = 1_000_000;
  if (!body?.memberId || !Number.isFinite(amount) || amount <= 0 || amount > MAX_FEE_AMOUNT) {
    return NextResponse.json({ status: "error", message: "Member and a valid amount are required." }, { status: 400 });
  }

  const method = body.method === "cash" || body.method === "upi" ? body.method : "manual";

  const requestedDuration = Number(body?.durationMonths);
  const durationMonths = (
    PAYMENT_DURATION_MONTHS_OPTIONS.includes(requestedDuration as PaymentDurationMonths) ? requestedDuration : 1
  ) as PaymentDurationMonths;

  try {
    await recordManualPayment(body.memberId, amount, method, durationMonths);
    await recordAuditLog(session.adminId, "manual_payment", { memberId: body.memberId, amount, durationMonths });
    return NextResponse.json({ status: "ok" });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ status: "error", message: "Could not record payment." }, { status: 500 });
  }
}
